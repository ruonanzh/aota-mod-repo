extends RefCounted

# ENet handles ordered UDP delivery and retransmission. The application ACK
# covers the state after the asynchronous game action has finished.
signal changed
signal request(seat: int, command: Dictionary)
signal snapshot(data: Dictionary)
signal command(data: Dictionary)
signal preview(sender: int, data: Dictionary)
signal control(data: Dictionary)
var control_id := 0
var last_control := {}
var preview_id := 0
var received_preview := 0
var suppress_previews := false
signal released
signal failed(reason: String)
signal ended(reason: String)

const DEFAULT_PORT = 39731
var server_port := DEFAULT_PORT
const PROTOCOL = 9
const LEAVE = 1234
const ACK_TIMEOUT = 20000
const ACK_WARNING = 6000
const IDLE_PING = 5000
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
# Seats and request numbers outlive the ENet peers carrying them.
var join_ids := {}
var pending_request := {}
var connected := false
var last_digest := ""
var revision := 0
var pending_snapshots := {}
var last_snapshot := {}
var locked := false
var sequence := 0
var active := {}
var checks := {}
var execution_deadline := 0
var last_error := ""

func _server_port() -> int:
    var path := OS.get_executable_path().get_base_dir().path_join("GDPatch/astral_trio_server.json")
    if not FileAccess.file_exists(path):
        return DEFAULT_PORT
    var settings = JSON.parse_string(FileAccess.get_file_as_string(path).trim_prefix("\ufeff"))
    if not settings is Dictionary:
        return 0
    var value = settings.get("server_port")
    if typeof(value) != TYPE_FLOAT and typeof(value) != TYPE_INT:
        return 0
    if value < 1024 or value > 65535 or value != int(value):
        return 0
    return int(value)

func host() -> Error:
    server_port = _server_port()
    if not server_port:
        return ERR_INVALID_DATA
    socket = ENetConnection.new()
    var err := socket.create_host_bound("127.0.0.1", server_port, 6, 2)
    if err != OK:
        socket = null
        return err
    seat = 1
    connected = true
    code = Crypto.new().generate_random_bytes(4).hex_encode()
    return OK

func join(address: String, port: int, pin: String) -> Error:
    join_host = address
    join_port = port
    code = pin.strip_edges().to_lower()
    join_id = Crypto.new().generate_random_bytes(16).hex_encode()
    deadline = Time.get_ticks_msec() + ACK_TIMEOUT
    return _connect_guest()

func _connect_guest() -> Error:
    retry_at = 0
    socket = ENetConnection.new()
    var err := socket.create_host(1, 1)
    if err != OK:
        socket = null
        return err
    upstream = socket.connect_to_host(join_host, join_port, 2)
    if upstream == null:
        socket.destroy()
        socket = null
        return ERR_CANT_CONNECT
    # A lost handshake needs a fresh ENet peer within the overall join budget.
    upstream.set_timeout(8, 4000, 8000)
    return OK

func send(peer: ENetPacketPeer, data: Dictionary):
    var result = peer.send(0, JSON.stringify(data).to_utf8_buffer(), RELIABLE)
    if result != OK:
        printerr("[astral_trio] ENet send failed: ", result)
    return result

func _retry():
    if socket:
        socket.destroy()
    socket = null
    upstream = null
    connected = false
    var now = Time.get_ticks_msec()
    retry_at = now + RETRY_DELAY
    # Transport retries never start or extend a game action deadline.
    printerr("[astral_trio] retrying join at ", now, " seat=", seat, " step=", sequence)

# Channel 1 carries disposable, sequenced previews. The server supplies the seat.
func send_preview(data: Dictionary, sender: int):
    if suppress_previews or not connected:
        return
    if seat == sender:
        preview_id += 1
        data.serial = preview_id
        data.epoch = sequence
        data.control = control_id
    data.seat = sender
    var bytes = JSON.stringify(data).to_utf8_buffer()
    if seat == 1:
        for peer in members:
            if members[peer] != sender:
                peer.send(1, bytes, 0)
    else:
        upstream.send(1, bytes, 0)

func assign(op: Dictionary):
    control_id += 1
    received_preview = 0
    op.control = control_id
    op.epoch = sequence
    last_control = op
    broadcast({"control": op})

func submit(epoch: int, action: String, value: int, args := {}):
    if seat == 0 or waiting != 0:
        return
    if action in ["cycle", "portrait"]:
        var choice = {"action": action, "value": value}
        if seat == 1:
            request.emit(1, choice)
        elif connected:
            send(upstream, {"choice": choice})
        return
    serial += 1
    var cmd := {"id": serial, "epoch": epoch, "control": control_id, "action": action, "value": value, "args": args}
    if seat == 1:
        request.emit(1, cmd)
    else:
        waiting = serial
        pending_request = cmd
        deadline = Time.get_ticks_msec() + ACK_TIMEOUT
        if connected and send(upstream, cmd) != OK:
            _retry()

func broadcast(data: Dictionary):
    for peer in members:
        send(peer, data)

func publish(data: Dictionary):
    # Roster browsing is reliable, but does not delay the next selection.
    if data.phase == "lobby" and last_snapshot.get("phase") == "lobby" and last_snapshot.online == data.online:
        last_snapshot = data
        broadcast({"state": data})
        return
    revision += 1
    last_snapshot = data
    for slot in join_ids.values():
        if not pending_snapshots.has(slot):
            pending_snapshots[slot] = Time.get_ticks_msec()
    broadcast({"state": data, "revision": revision})

func lobby_ready() -> bool:
    return join_ids.size() == 2 and pending_snapshots.is_empty()

func waiting_for_ack(now: int) -> String:
    if seat == 1:
        for slot in join_ids.values():
            if pending_snapshots.has(slot) and now - pending_snapshots[slot] >= ACK_WARNING:
                return str(slot) + "P"
            if execution_deadline and now >= execution_deadline - ACK_TIMEOUT + ACK_WARNING and not checks.has(slot):
                return str(slot) + "P"
    elif (deadline and waiting and now >= deadline - ACK_TIMEOUT + ACK_WARNING) or (
        execution_deadline and checks.has(seat) and now >= execution_deadline - ACK_TIMEOUT + ACK_WARNING):
        return "1P"
    return ""

func begin(op: Dictionary):
    last_snapshot = {}
    pending_snapshots.clear()
    sequence += 1
    op.control = control_id
    op.seq = sequence
    active = op
    checks.clear()
    execution_deadline = Time.get_ticks_msec() + ACK_TIMEOUT
    broadcast({"command": op})

func completed(digest: String):
    if active.is_empty() or checks.has(seat):
        return
    checks[seat] = digest
    printerr("TRIO ", sequence, " ", active.action, " ", digest)
    if seat != 1 and connected:
        send(upstream, {"done": sequence, "digest": digest})

func release_if_ready():
    if active.is_empty() or not checks.has(seat) or seat != 1:
        return
    for slot in join_ids.values():
        if not checks.has(slot):
            return
        if checks[slot] != checks[1]:
            last_error = "State mismatch at step %d on %dP" % [sequence, slot]
            return
    broadcast({"release": sequence})
    _release()

func _release():
    last_control = {}
    received_preview = 0
    last_digest = checks[seat]
    active = {}
    execution_deadline = 0
    released.emit()

func _admit(peer, msg):
    pending.erase(peer)
    var attempt = msg.get("attempt", "")
    var slot: int = join_ids.get(attempt, 0) if attempt is String else 0
    if (not attempt is String or attempt.length() != 32 or msg.get("version") != PROTOCOL
            or msg.get("code") != code or (not slot and (locked or join_ids.size() >= 2 or msg.get("resume", false)))):
        send(peer, {"end": "Check room code, version and open seats"})
        peer.peer_disconnect_later()
        return
    var returning = slot != 0
    if returning:
        var previous = members.find_key(slot)
        if previous:
            members.erase(previous)
            previous.peer_disconnect_later()
    else:
        slot = 3 if join_ids.values().has(2) else 2
        join_ids[attempt] = slot
        seen[slot] = 0
    members[peer] = slot
    # At most one command can be uncommitted. The guest may have missed
    # its predecessor's release, the command itself, or only its receipt.
    var committed = sequence if active.is_empty() else sequence - 1
    send(peer, {"seat": slot, "committed": committed, "digest": last_digest})
    printerr("[astral_trio] admitted ", slot, "P returning=", returning, " step=", sequence)
    if returning:
        if not last_snapshot.is_empty():
            if pending_snapshots.has(slot):
                send(peer, {"state": last_snapshot, "revision": revision})
            else:
                send(peer, {"state": last_snapshot})
        if not last_control.is_empty():
            send(peer, {"control": last_control})
        if not active.is_empty():
            send(peer, {"command": active})
        send(peer, {"state": {"online": [1] + join_ids.values()}})
    else:
        changed.emit()

func _resume(msg):
    var committed = msg.get("committed")
    if msg.seat != seat or (committed != sequence and committed != sequence - 1):
        last_error = "Resume sequence mismatch"
        return
    if committed == sequence:
        if not active.is_empty():
            if not checks.has(seat):
                last_error = "Missing local execution receipt"
                return
            _release()
        if msg.get("digest") != last_digest:
            last_error = "Resume state mismatch"
            return
    elif active.is_empty() or msg.get("digest") != last_digest:
        last_error = "Resume history mismatch"
        return
    connected = true
    if waiting:
        send(upstream, pending_request)
    printerr("[astral_trio] resumed ", seat, "P at step ", sequence)

func _receive(peer, channel, packet: PackedByteArray):
    if packet.size() > (1024 if seat == 1 or channel == 1 else 262144):
        return
    var msg = JSON.parse_string(packet.get_string_from_utf8())
    if not msg is Dictionary:
        return
    if channel == 1:
        if not connected or not active.is_empty() or msg.get("epoch") != sequence or msg.get("control") != control_id:
            return
        var sender = members.get(peer, 0) if seat == 1 else msg.get("seat", 0)
        # JSON decodes seat numbers as floats. Array membership is type-sensitive.
        if (sender == 1 or sender == 2 or sender == 3) and typeof(msg.get("serial")) == TYPE_FLOAT and msg.serial > received_preview:
            preview.emit(int(sender), msg)
        return
    if seat == 1:
        if pending.has(peer):
            _admit(peer, msg)
        elif members.has(peer):
            if msg.get("choice") is Dictionary and not locked and msg.choice.get("action") in ["cycle", "portrait"]:
                request.emit(members[peer], msg.choice)
            elif msg.has("failed"):
                last_error = "Execution failed on %dP" % members[peer]
            elif msg.has("snapshot_ack"):
                if msg.snapshot_ack == revision:
                    pending_snapshots.erase(members[peer])
            elif msg.get("done") == sequence and not active.is_empty() and msg.get("digest") is String:
                var slot = members[peer]
                if not checks.has(slot):
                    checks[slot] = msg.digest
            elif typeof(msg.get("id")) == TYPE_FLOAT:
                var slot = members[peer]
                if msg.id == seen[slot] + 1:
                    seen[slot] += 1
                    request.emit(slot, msg)
                if socket and members.has(peer) and msg.id == seen[slot]:
                    send(peer, {"ack": seen[slot]})
    elif msg.has("end"):
        ended.emit(str(msg.end))
    elif msg.get("seat") == 2 or msg.get("seat") == 3:
        if seat:
            _resume(msg)
            return
        connected = true
        seat = int(msg.seat)
        print("[astral_trio] joined ", seat, "P at ", Time.get_ticks_msec())
        sequence = int(msg.committed)
        deadline = 0
        changed.emit()
    elif msg.get("state") is Dictionary and seat > 1:
        snapshot.emit(msg.state)
        if msg.has("revision") and socket:
            send(upstream, {"snapshot_ack": msg.revision})
    elif msg.get("control") is Dictionary and seat > 1:
        var op = msg.control
        if op.epoch == sequence and op.control > control_id:
            control_id = int(op.control)
            received_preview = 0
            control.emit(op)
    elif msg.get("command") is Dictionary and seat > 1:
        if msg.command.get("seq") == sequence and not active.is_empty():
            if checks.has(seat):
                send(upstream, {"done": sequence, "digest": checks[seat]})
            return
        if not active.is_empty() or msg.command.get("seq") != sequence + 1:
            last_error = "Command sequence mismatch"
            return
        active = msg.command
        control_id = int(active.control)
        sequence += 1
        execution_deadline = Time.get_ticks_msec() + ACK_TIMEOUT
        checks.clear()
        command.emit(active)
    elif msg.get("release") == sequence and checks.has(seat) and not active.is_empty():
        _release()
    elif waiting and msg.get("ack") == waiting:
        pending_request = {}
        waiting = 0
        deadline = 0

func poll():
    var now := Time.get_ticks_msec()
    if seat == 1:
        for slot in pending_snapshots.keys():
            if now - pending_snapshots[slot] > ACK_TIMEOUT:
                if locked:
                    last_error = "Lobby confirmation timed out (%dP)" % slot
                else:
                    _remove_seat(slot)
    if execution_deadline and now > execution_deadline:
        last_error = "Command timed out at step %d" % sequence
    if not last_error.is_empty():
        if seat > 1 and connected:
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
            _retry()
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
                # Transport liveness only schedules reconnects, never forfeits a seat.
                peer.ping_interval(IDLE_PING)
                peer.set_timeout(16, 6000, 12000)
                if seat == 1:
                    pending[peer] = now + ACK_TIMEOUT
                else:
                    send(peer, {"version": PROTOCOL, "code": code, "attempt": join_id, "resume": seat > 0})
            ENetConnection.EVENT_RECEIVE:
                _receive(peer, event[3], peer.get_packet())
            ENetConnection.EVENT_DISCONNECT:
                pending.erase(peer)
                if peer == upstream:
                    _retry()
                    return
                var slot = members.get(peer, 0)
                if members.erase(peer):
                    printerr("[astral_trio] left ", slot, "P at ", now, " planned=", event[2] == LEAVE,
                        " locked=", locked, " step=", sequence)
                    if event[2] == LEAVE:
                        _remove_seat(slot)
            ENetConnection.EVENT_ERROR:
                if seat == 1:
                    ended.emit("Network error")
                else:
                    _retry()
                return
    if socket:
        socket.flush()

func _remove_seat(slot: int):
    var peer = members.find_key(slot)
    if peer:
        members.erase(peer)
        peer.peer_disconnect_later()
    join_ids.erase(join_ids.find_key(slot))
    pending_snapshots.erase(slot)
    seen.erase(slot)
    changed.emit()

func close(reason := ""):
    if socket:
        for peer in members:
            send(peer, {"end": reason if reason else "Room closed"})
        if upstream and seat > 1 and upstream.get_state() == ENetPacketPeer.STATE_CONNECTED:
            if reason.is_empty():
                upstream.peer_disconnect(LEAVE)
                deadline = Time.get_ticks_msec() + 6000
                socket.flush()
                return
            upstream.peer_disconnect(0)
        socket.flush()
        if seat == 1 and not members.is_empty():
            # Keep servicing the reliable end packet after the game leaves the room.
            for peer in members:
                peer.peer_disconnect_later()
            deadline = Time.get_ticks_msec() + 6000
        else:
            destroy()

func drain() -> bool:
    if not socket:
        return true
    for i in 64:
        var event = socket.service(0)
        if event[0] == ENetConnection.EVENT_NONE:
            break
        if event[0] == ENetConnection.EVENT_DISCONNECT:
            if event[1] == upstream:
                destroy()
                return true
            members.erase(event[1])
        elif event[0] == ENetConnection.EVENT_CONNECT:
            send(event[1], {"end": "Room closed"})
            event[1].peer_disconnect_later()
    if (seat == 1 and members.is_empty()) or Time.get_ticks_msec() >= deadline:
        destroy()
    return not socket

func destroy():
    if socket:
        socket.destroy()
        socket = null
