extends RefCounted

# This control surface stays on loopback. Only the UDP room uses the tunnel.
const AUTHORITY = "127.0.0.1:39732"
const ORIGIN = "http://" + AUTHORITY
var server := TCPServer.new()
var clients := {}
var token := Crypto.new().generate_random_bytes(16).hex_encode()

func start():
    return server.listen(39732, "127.0.0.1") == OK

func close():
    server.stop()
    clients.clear()

func poll(data: Dictionary, submit: Callable):
    if not server.is_listening():
        return
    var now := Time.get_ticks_msec()
    if clients.size() < 8 and server.is_connection_available():
        clients[server.take_connection()] = {"expires": now + 2000, "head": ""}
    for peer in clients.keys():
        peer.poll()
        var client = clients[peer]
        var count = peer.get_available_bytes()
        if peer.get_status() != StreamPeerTCP.STATUS_CONNECTED or now > client.expires or count + client.head.length() > 8192:
            clients.erase(peer)
            continue
        if not count:
            continue
        client.head += peer.get_string(count)
        if not "\r\n\r\n" in client.head:
            continue
        _respond(peer, client.head.get_slice("\r\n\r\n", 0), data, submit)
        clients.erase(peer)

func _respond(peer, request: String, data, submit):
    var lines := request.split("\r\n")
    var headers := request.to_lower().split("\r\n")
    if not ("host: " + AUTHORITY) in headers:
        return
    var status := "200 OK"
    var body := ""
    if lines[0] == "GET / HTTP/1.1":
        body = _html(data)
    elif ("origin: " + ORIGIN) in headers:
        var path := "POST /assign/%s/%s/" % [token, data.get("epoch", -1)]
        for slot in data.get("available", []):
            if lines[0] == path + str(slot) + " HTTP/1.1" and not data.paused:
                submit.call("pick", slot)
                submit.call("delegate", slot)
                status = "303 See Other\r\nLocation: /"
                break
    if body.is_empty() and status == "200 OK":
        status = "403 Forbidden"
    var content := body.to_utf8_buffer()
    var head := "HTTP/1.1 %s\r\nCache-Control: no-store\r\nContent-Type: text/html; charset=utf-8\r\n" % status
    head += "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'\r\n"
    head += "Referrer-Policy: no-referrer\r\nContent-Length: %d\r\nConnection: close\r\n\r\n" % content.size()
    peer.put_data(head.to_utf8_buffer() + content)
    peer.disconnect_from_host()

func _html(data) -> String:
    var page := """<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="3">
<title>Astral Trio</title><style>
body{margin:8vh auto;max-width:38rem;padding:0 1rem;background:#171426;color:#faf0d1;font:17px system-ui}
h1{color:#f2c576}section{border-top:1px solid #544e63;padding:1rem 0}form{display:inline}
button{background:#f2c576;border:0;border-radius:5px;padding:.6rem;margin-right:1rem;font:inherit;cursor:pointer}
</style><h1>Astral Trio</h1>"""
    page += "<section>UDP 39731 · %s/3 · %s</section>" % [data.online.size(), data.phase]
    for i in 3:
        var job = data.jobs[i].xml_escape() if data.has("jobs") else ["Knight", "Mage", "Rogue"][i]
        var status = "Online" if i+1 in data.online else ("Waiting" if data.phase == "lobby" else "Host control")
        page += "<section>%dP　%s　%s</section>" % [i+1, job, status]
    if data.has("turn"):
        page += "<p>Turn %d · %s</p>" % [data.turn, ("%dP" % data.owner) if data.owner else "Host"]
        if not data.paused:
            for slot in data.available:
                page += '<form method="post" action="/assign/%s/%d/%d"><button>Assign %dP</button></form>' % [token, data.epoch, slot, slot]
    return page
