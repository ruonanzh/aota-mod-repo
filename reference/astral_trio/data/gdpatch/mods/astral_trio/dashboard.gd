extends RefCounted

# Only the game UDP port goes through Playit.
const PORT = 39732
const AUTHORITY = "127.0.0.1:%d" % PORT
const ORIGIN = "http://" + AUTHORITY
const JAVASCRIPT = """
const status = document.querySelector('#status');
const feedback = document.querySelector('#feedback');
let shown = status.innerHTML;
async function refresh() {
    try {
        const response = await fetch('/status', {cache: 'no-store', signal: AbortSignal.timeout(2500)});
        if (!response.ok) throw new Error();
        const html = await response.text();
        if (html !== shown) {
            const oldCode = document.querySelector('#room-code');
            const code = oldCode && oldCode.value;
            status.innerHTML = html;
            const newCode = document.querySelector('#room-code');
            if (code !== (newCode && newCode.value)) feedback.textContent = '';
            shown = html;
        }
    } catch {
        status.textContent = status.dataset.waiting;
        feedback.textContent = '';
        shown = '';
    } finally {
        setTimeout(refresh, 1500);
    }
}
status.addEventListener('click', async (event) => {
    const button = event.target.closest('#copy-code');
    if (!button) return;
    const code = document.querySelector('#room-code');
    try {
        await navigator.clipboard.writeText(code.value);
    } catch {
        code.select();
        if (!document.execCommand('copy')) {
            feedback.textContent = button.dataset.select;
            return;
        }
    }
    if (code.isConnected) feedback.textContent = button.dataset.copied;
});
setTimeout(refresh, 1500);
"""

var server := TCPServer.new()
var clients := {}
var token := ""
var room_code := ""

func start_room(code: String) -> bool:
    if not server.is_listening() and server.listen(PORT, "127.0.0.1") != OK:
        return false
    room_code = code
    token = Crypto.new().generate_random_bytes(16).hex_encode()
    return true

func clear_room():
    room_code = ""
    token = ""

func close():
    clear_room()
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
    var type := "text/html"
    var body := ""
    match lines[0]:
        "GET / HTTP/1.1":
            body = _html(data)
        "GET /status HTTP/1.1":
            body = _room_html(data)
        "GET /dashboard.js HTTP/1.1":
            type = "text/javascript"
            body = JAVASCRIPT
        _:
            status = "403 Forbidden"
            if not room_code.is_empty() and ("origin: " + ORIGIN) in headers and not data.get("paused", true):
                var path := "POST /assign/%s/%s/" % [token, data.get("epoch", -1)]
                for slot in data.get("available", []):
                    if lines[0] == path + str(slot) + " HTTP/1.1":
                        submit.call("pick", slot)
                        submit.call("delegate", slot)
                        status = "303 See Other\r\nLocation: /"
                        break
    var content := body.to_utf8_buffer()
    var head := "HTTP/1.1 %s\r\nCache-Control: no-store\r\nContent-Type: %s; charset=utf-8\r\n" % [status, type]
    head += "Content-Security-Policy: default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'\r\n"
    head += "Referrer-Policy: no-referrer\r\nContent-Length: %d\r\nConnection: close\r\n\r\n" % content.size()
    peer.put_data(head.to_utf8_buffer() + content)
    peer.disconnect_from_host()

func _words(zh: String, en: String) -> String:
    return zh if TranslationServer.get_locale().begins_with("zh") else en

func _waiting() -> String:
    return _words("等待房主开房", "Waiting for the host to open a room")

func _html(data: Dictionary) -> String:
    var page := """<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Astral Trio</title><style>
body{margin:8vh auto;max-width:38rem;padding:0 1rem;background:#171426;color:#faf0d1;font:17px system-ui}
h1{color:#f2c576}section{border-top:1px solid #544e63;padding:1rem 0}form{display:inline}
button{background:#f2c576;border:0;border-radius:5px;padding:.6rem;margin-right:1rem;font:inherit;cursor:pointer}
.invite{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem}
input{font:bold 1.1em ui-monospace,monospace;color:inherit;background:#252030;border:1px solid #736051;border-radius:5px;padding:.5rem;width:9ch;text-align:center}
#feedback{min-height:1.5em;color:#f2c576}
</style><script defer src="/dashboard.js"></script><h1>Astral Trio</h1>"""
    page += '<main id="status" data-waiting="%s">%s</main>' % [_waiting().xml_escape(true), _room_html(data)]
    return page + '<p id="feedback" role="status"></p>'

func _room_html(data: Dictionary) -> String:
    if room_code.is_empty():
        return "<section>%s</section>" % _waiting()
    var page := '<section class="invite"><label for="room-code">%s</label>' % _words("房间码", "Room code")
    page += '<input id="room-code" readonly value="%s">' % room_code.xml_escape(true)
    page += '<button id="copy-code" type="button" data-copied="%s" data-select="%s">%s</button></section>' % [
        _words("房间码已复制", "Room code copied"), _words("已选中房间码，请手动复制", "Room code selected. Copy it manually."),
        _words("复制", "Copy room code"),
    ]
    var online: Array = data.get("online", [])
    var phase: String = data.get("phase", "lobby")
    page += "<section>%d/3 · %s</section>" % [online.size(), phase.xml_escape()]
    for i in 3:
        var job = data.jobs[i].xml_escape() if data.has("jobs") else ["Knight", "Mage", "Rogue"][i]
        var status = "Online" if i+1 in online else ("Waiting" if phase == "lobby" else "Host control")
        page += "<section>%dP　%s　%s</section>" % [i+1, job, status]
    if data.has("turn"):
        page += "<p>Turn %d · %s</p>" % [data.turn, ("%dP" % data.owner) if data.owner else "Host"]
        if not data.paused:
            for slot in data.available:
                page += '<form method="post" action="/assign/%s/%d/%d"><button>Assign %dP</button></form>' % [token, data.epoch, slot, slot]
    return page
