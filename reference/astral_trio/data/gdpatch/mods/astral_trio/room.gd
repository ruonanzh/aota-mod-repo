extends RefCounted

# ENet handles ordered UDP delivery and retransmission. The application ACK
# covers the state after the asynchronous game action has finished.
signal changed
signal request(seat: int, command: Dictionary)
signal snapshot(data: Dictionary)
signal command(data: Dictionary)
signal released
signal failed(reason: String)
signal ended(reason: String)

const PORT = 39731
const PROTOCOL = 6
const LEAVE = 1234
const EXECUTION_TIMEOUT = 30000
const JOIN_TIMEOUT = 30000
const RETRY_DELAY = 1200
const RELIABLE = ENetPacketPeer.FLAG_RELIABLE
var socket: ENetConnection
var upstream: ENetPacketPeer
var seat := 0
var code := ""
var members := {}
var pending := {}
var seen := {}
var serial := 0
var waiting := 0
var deadline := 0
var retry_at := 0
var join_host := ""
var join_port := 0
var join_id := ""
var join_ids := {}
var locked := false
var sequence := 0
var active := {}
var checks := {}
var execution_deadline := 0
var last_error := ""

func host() -> Error:
    socket = ENetConnection.new()
    var err := socket.create_host_bound("127.0.0.1", PORT, 6, 1)
    if err != OK:
        socket = null
        return err
    seat = 1
    code = Crypto.new().generate_random_bytes(4).hex_encode()
    return OK

func join(address: String, port: int, pin: String) -> Error:
    join_host = address
    join_port = port
    code = pin.strip_edges().to_lower()
    join_id = Crypto.new().generate_random_bytes(16).hex_encode()
    deadline = Time.get_ticks_msec() + JOIN_TIMEOUT
    return _connect_guest()

func _connect_guest() -> Error:
    retry_at = 0
    socket = ENetConnection.new()
    var err := socket.create_host(1, 1)
    if err != OK:
        socket = null
        return err
    upstream = socket.connect_to_host(join_host, join_port, 1)
    if upstream == null:
        close()
        return ERR_CANT_CONNECT
    # A lost handshake needs a fresh ENet peer within the overall join budget.
    upstream.set_timeout(8, 4000, 8000)
    return OK

func send(peer: ENetPacketPeer, data: Dictionary):
    var result = peer.send(0, JSON.stringify(data).to_utf8_buffer(), RELIABLE)
    if result != OK:
        printerr("[astral_trio] ENet send failed: ", result)
    return result

func submit(epoch: int, action: String, value: int):
    if seat == 0 or waiting != 0:
        return
    serial += 1
    var cmd := {"id": serial, "epoch": epoch, "action": action, "value": value}
    if seat == 1:
        request.emit(1, cmd)
    else:
        if send(upstream, cmd) == OK:
            waiting = serial
            deadline = Time.get_ticks_msec() + EXECUTION_TIMEOUT
        else:
            ended.emit("Connection lost")

func broadcast(data: Dictionary):
    for peer in members:
        send(peer, data)

func begin(op: Dictionary):
    sequence += 1
    op.seq = sequence
    active = op
    checks.clear()
    execution_deadline = Time.get_ticks_msec() + EXECUTION_TIMEOUT
    broadcast({"command": op})

func completed(digest: String):
    if active.is_empty() or checks.has(seat):
        return
    checks[seat] = digest
    printerr("TRIO ", sequence, " ", active.action, " ", digest)
    if seat != 1:
        send(upstream, {"done": sequence, "digest": digest})

func release_if_ready():
    if active.is_empty() or not checks.has(seat) or seat != 1:
        return
    for slot in members.values():
        if not checks.has(slot):
            return
        if checks[slot] != checks[1]:
            last_error = "State mismatch at step %d on %dP" % [sequence, slot]
            return
    broadcast({"release": sequence})
    _release()

func _release():
    active = {}
    execution_deadline = 0
    released.emit()

func _admit(peer, msg):
    pending.erase(peer)
    var attempt = msg.get("attempt", "")
    if not attempt is String or attempt.length() != 32:
        attempt = ""
    var previous = join_ids.get(attempt)
    if locked or (members.size() >= 2 and not previous) or msg.get("version") != PROTOCOL or msg.get("code") != code:
        send(peer, {"end": "Check room code, version and open seats"})
        peer.peer_disconnect_later()
        return
    var slot := 3 if members.values().has(2) else 2
    # The seat reply can be lost after admission. A retry owns its original seat.
    if previous:
        slot = members[previous]
        members.erase(previous)
        seen.erase(previous)
        previous.peer_disconnect_now()
    if not attempt.is_empty():
        join_ids[attempt] = peer
    members[peer] = slot
    seen[peer] = 0
    print("[astral_trio] admitted ", slot, "P at ", Time.get_ticks_msec())
    send(peer, {"seat": slot, "seq": sequence})
    changed.emit()

func _receive(peer, channel, packet: PackedByteArray):
    if channel != 0 or packet.size() > (512 if seat == 1 else 262144):
        return
    var msg = JSON.parse_string(packet.get_string_from_utf8())
    if not msg is Dictionary:
        return
    if seat == 1:
        if pending.has(peer):
            _admit(peer, msg)
        elif members.has(peer):
            if msg.has("failed"):
                last_error = "Execution failed on %dP" % members[peer]
            elif msg.get("done") == sequence and not active.is_empty() and msg.get("digest") is String:
                var slot = members[peer]
                if not checks.has(slot):
                    checks[slot] = msg.digest
            elif typeof(msg.get("id")) == TYPE_FLOAT and msg.id == seen[peer] + 1:
                seen[peer] += 1
                request.emit(members[peer], msg)
                if socket and members.has(peer):
                    send(peer, {"ack": seen[peer]})
    elif msg.has("end"):
        ended.emit(str(msg.end))
    elif seat == 0 and (msg.get("seat") == 2 or msg.get("seat") == 3):
        seat = int(msg.seat)
        print("[astral_trio] joined ", seat, "P at ", Time.get_ticks_msec())
        sequence = int(msg.seq)
        deadline = 0
        changed.emit()
    elif msg.get("state") is Dictionary and seat > 1:
        snapshot.emit(msg.state)
    elif msg.get("command") is Dictionary and seat > 1:
        if not active.is_empty() or msg.command.get("seq") != sequence + 1:
            last_error = "Command sequence mismatch"
            return
        active = msg.command
        sequence += 1
        execution_deadline = Time.get_ticks_msec() + EXECUTION_TIMEOUT
        checks.clear()
        command.emit(active)
    elif msg.get("release") == sequence and checks.has(seat) and not active.is_empty():
        _release()
    elif msg.get("ack") == waiting:
        waiting = 0
        deadline = 0

func poll():
    var now := Time.get_ticks_msec()
    if execution_deadline and now > execution_deadline:
        last_error = "Command timed out at step %d" % sequence
    if not last_error.is_empty():
        if seat > 1 and upstream:
            send(upstream, {"failed": sequence})
        failed.emit(last_error)
        return
    if deadline and now > deadline:
        if seat == 0:
            ended.emit("Join timed out")
        else:
            failed.emit("Command receipt timed out")
        return
    if retry_at:
        if now >= retry_at and _connect_guest() != OK:
            ended.emit("Connection failed")
        return
    for peer in pending.keys():
        if now > pending[peer]:
            pending.erase(peer)
            peer.peer_disconnect()
    for i in 64:
        if socket == null:
            return
        var event := socket.service(0)
        var peer = event[1]
        match event[0]:
            ENetConnection.EVENT_NONE:
                break
            ENetConnection.EVENT_CONNECT:
                # Allow ENet retransmissions through a short tunnel interruption.
                peer.set_timeout(32, 20000, EXECUTION_TIMEOUT)
                if seat == 1:
                    pending[peer] = now + JOIN_TIMEOUT
                else:
                    send(peer, {"version": PROTOCOL, "code": code, "attempt": join_id})
            ENetConnection.EVENT_RECEIVE:
                _receive(peer, event[3], peer.get_packet())
            ENetConnection.EVENT_DISCONNECT:
                pending.erase(peer)
                if peer == upstream:
                    if seat == 0 and now + RETRY_DELAY < deadline:
                        socket.destroy()
                        socket = null
                        upstream = null
                        retry_at = now + RETRY_DELAY
                        printerr("[astral_trio] retrying join at ", now)
                    else:
                        ended.emit("Join timed out" if seat == 0 else "Disconnected")
                    return
                var slot = members.get(peer, 0)
                if members.erase(peer):
                    printerr("[astral_trio] left ", slot, "P at ", now, " planned=", event[2] == LEAVE,
                        " locked=", locked, " step=", sequence)
                    join_ids.erase(join_ids.find_key(peer))
                    seen.erase(peer)
                    if locked and event[2] != LEAVE:
                        last_error = "Player connection timed out (%dP)" % slot
                        return
                    changed.emit()
            ENetConnection.EVENT_ERROR:
                ended.emit("Network error")
                return
    if socket:
        socket.flush()

func close(reason := ""):
    if socket:
        for peer in members:
            send(peer, {"end": reason if reason else "Room closed"})
        if upstream and seat > 1:
            if upstream.get_state() == ENetPacketPeer.STATE_CONNECTED:
                upstream.peer_disconnect(LEAVE if reason.is_empty() else 0)
        socket.flush()
        socket.destroy()
        socket = null
