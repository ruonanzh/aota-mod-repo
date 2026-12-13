extends RefCounted

# ENet channel 0 carries ordered commands and snapshots. Channel 1 carries
# disposable frames. Retransmitting an old JPEG can saturate ENet's reliable
# window and stall the next state even on a different channel.
signal changed
signal request(seat: int, command: Dictionary)
signal snapshot(data: Dictionary)
signal picture(data: PackedByteArray)
signal ended(reason: String)

const PORT = 39731
const PROTOCOL = 1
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
var locked := false
var frame_count := 0
var frame_bytes := 0

func host() -> Error:
    socket = ENetConnection.new()
    var err := socket.create_host_bound("127.0.0.1", PORT, 6, 2)
    if err != OK:
        socket = null
        return err
    seat = 1
    code = Crypto.new().generate_random_bytes(4).hex_encode()
    return OK

func join(address: String, port: int, pin: String) -> Error:
    socket = ENetConnection.new()
    var err := socket.create_host(1, 2)
    if err != OK:
        socket = null
        return err
    code = pin.strip_edges().to_lower()
    upstream = socket.connect_to_host(address, port, 2)
    if upstream == null:
        close()
        return ERR_CANT_CONNECT
    deadline = Time.get_ticks_msec() + 12000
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
        else:
            ended.emit("Connection lost")

func publish(data: Dictionary):
    for peer in members:
        send(peer, {"state": data})

func stream(jpg: PackedByteArray, data: Dictionary):
    if jpg.is_empty() or jpg.size() > 256000:
        return
    # Bind the displayed preview to the exact turn and tile it depicts.
    var packet := PackedByteArray()
    packet.resize(8)
    packet.encode_u32(0, data.get("epoch", 0))
    packet.encode_s32(4, data.get("hover", -1))
    packet.append_array(jpg)
    frame_count += 1
    frame_bytes += jpg.size()
    for peer in members:
        peer.send(1, packet, ENetPacketPeer.FLAG_UNRELIABLE_FRAGMENT)

func _admit(peer, msg):
    pending.erase(peer)
    if locked or members.size() >= 2 or msg.get("version") != PROTOCOL or msg.get("code") != code:
        send(peer, {"end": "Room full, started or invalid code"})
        peer.peer_disconnect_later()
        return
    var slot := 3 if members.values().has(2) else 2
    members[peer] = slot
    seen[peer] = 0
    send(peer, {"seat": slot})
    changed.emit()

func _receive(peer, channel, packet: PackedByteArray):
    if seat != 1 and channel == 1:
        if seat > 1 and packet.size() > 8 and packet.size() <= 256008:
            picture.emit(packet)
        return
    if channel != 0 or packet.size() > (512 if seat == 1 else 64000):
        return
    var msg = JSON.parse_string(packet.get_string_from_utf8())
    if not msg is Dictionary:
        return
    if seat == 1:
        if pending.has(peer):
            _admit(peer, msg)
        elif members.has(peer):
            if typeof(msg.get("id")) == TYPE_FLOAT and msg.id == seen[peer] + 1:
                seen[peer] += 1
                request.emit(members[peer], msg)
                send(peer, {"ack": seen[peer]})
    elif msg.has("end"):
        ended.emit(str(msg.end))
    elif seat == 0 and (msg.get("seat") == 2 or msg.get("seat") == 3):
        seat = int(msg.seat)
        deadline = 0
        changed.emit()
    elif msg.get("state") is Dictionary and seat > 1:
        snapshot.emit(msg.state)
    elif msg.get("ack") == waiting:
        waiting = 0

func poll():
    var now := Time.get_ticks_msec()
    if deadline and now > deadline:
        ended.emit("Join timed out")
        return
    for peer in pending.keys():
        if now > pending[peer]:
            pending.erase(peer)
            peer.peer_disconnect_now()
    for i in 64:
        if socket == null:
            return
        var event := socket.service(0)
        var peer = event[1]
        match event[0]:
            ENetConnection.EVENT_NONE:
                break
            ENetConnection.EVENT_CONNECT:
                peer.set_timeout(8, 3000, 10000)
                if seat == 1:
                    pending[peer] = now + 5000
                else:
                    send(peer, {"version": PROTOCOL, "code": code})
            ENetConnection.EVENT_RECEIVE:
                _receive(peer, event[3], peer.get_packet())
            ENetConnection.EVENT_DISCONNECT:
                pending.erase(peer)
                if peer == upstream:
                    ended.emit("Disconnected")
                    return
                if members.erase(peer):
                    seen.erase(peer)
                    changed.emit()
            ENetConnection.EVENT_ERROR:
                ended.emit("Network error")
                return
    if socket:
        socket.flush()

func close():
    if socket:
        for peer in members:
            send(peer, {"end": "Room closed"})
        if upstream and seat > 1:
            upstream.peer_disconnect()
        socket.flush()
        socket.destroy()
        socket = null
