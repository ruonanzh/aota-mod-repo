extends CanvasLayer

signal action(kind: String, value: int)
var controls := {}
var address := LineEdit.new()
var pin := LineEdit.new()
var input_guard := Control.new()
var shown := {}
var is_zh := false
var font: Font
var queued_tile := -1
var queued_epoch := -1
var target_at := 0

func _ready():
    layer = 1024
    process_mode = Node.PROCESS_MODE_ALWAYS
    is_zh = TranslationServer.get_locale().begins_with("zh")
    font = load("res://assets/fonts/chinese/ChillDuanHeiSongMedium.otf") if is_zh else load("res://assets/fonts/body_font.tres")
    input_guard.size = Vector2(640, 360)
    input_guard.hide()
    add_child(input_guard)
    for field in [address, pin]:
        field.add_theme_font_size_override("font_size", 12)
        field.max_length = 255
        field.hide()
        add_child(field)
    address.placeholder_text = "hostname:port"
    address.position = Vector2(174, 145)
    address.size = Vector2(292, 26)
    pin.placeholder_text = words("8 位房间码", "Room code")
    pin.position = Vector2(174, 176)
    pin.size = Vector2(292, 26)
    pin.max_length = 8

func words(zh, en):
    return zh if is_zh else en

func style(bg, edge):
    var box := StyleBoxFlat.new()
    box.bg_color = Color(bg)
    box.border_color = Color(edge)
    box.set_border_width_all(1)
    box.set_corner_radius_all(3)
    return box

func item(key: String, title: String, x: int, y: int, w: int, command := "", value := 0, enabled := true):
    var button: Button = controls.get(key)
    if not button:
        button = Button.new()
        button.name = key
        button.focus_mode = Control.FOCUS_NONE
        button.clip_text = true
        button.add_theme_font_override("font", font)
        button.add_theme_font_size_override("font_size", 12)
        button.add_theme_color_override("font_color", Color("ffe8ab"))
        button.add_theme_color_override("font_disabled_color", Color("baaf9b"))
        button.add_theme_stylebox_override("normal", style("211d35", "b49362"))
        button.add_theme_stylebox_override("hover", style("42375a", "ffe08c"))
        button.add_theme_stylebox_override("pressed", style("62517b", "ffe08c"))
        button.add_theme_stylebox_override("disabled", style("151324ee", "544e63"))
        button.pressed.connect(func(): action.emit(button.get_meta("command"), button.get_meta("value")))
        add_child(button)
        controls[key] = button
    button.set_meta("command", command)
    button.set_meta("value", value)
    button.text = title
    button.disabled = not enabled or command == ""
    button.mouse_filter = Control.MOUSE_FILTER_IGNORE if button.disabled else Control.MOUSE_FILTER_STOP
    button.position = Vector2(x, y)
    button.size = Vector2(w, 22)
    button.show()
    shown[key] = true

func draw_ui(mode: String, seat: int, data: Dictionary, note: String):
    shown.clear()
    address.visible = mode == "join"
    pin.visible = address.visible
    input_guard.visible = seat > 1 or mode in ["join", "connecting"]
    if not data.has("turn"):
        queued_tile = -1
    match mode:
        "menu":
            item("invite", words("加入游戏", "Join room"), 516, 326, 112, "join")
        "picker":
            item("multi", words("多人模式", "Multiplayer"), 485, 247, 118, "multi")
        "multi":
            item("host", words("作为主机", "Host"), 480, 110, 128, "host")
            item("join", words("加入游戏", "Join"), 480, 140, 128, "join")
            item("back", words("返回", "Back"), 480, 175, 128, "back")
        "join", "connecting":
            if mode == "connecting":
                item("header", words("连接中…", "Connecting..."), 174, 117, 292)
            else:
                item("header", words("加入游戏 · 公网地址和房间码", "Join with address and room code"), 174, 117, 292)
            if mode == "join":
                item("connect", words("连接", "Connect"), 174, 209, 140, "connect")
            item("cancel", words("返回", "Back"), 326, 209, 140, "back")
        "room":
            if seat > 1:
                item("leave", words("离开", "Leave"), 575, 332, 60, "leave")
                item("badge", "%dP" % seat, 5, 332, 34)
            if data.get("phase") in ["camp", "finish"]:
                var progress = data.progress
                var heading = words("等待房主选择", "Host choosing")
                if data.phase == "finish":
                    heading = words("胜利", "Victory") if progress.won else words("战败", "Defeat")
                item("camp", heading, 172, 76, 296)
                item("progress", "Lv. %d     EXP %d     %s %d" % [progress.level + 1, progress.xp, words("战斗", "Battles"), progress.completed], 172, 102, 296)
                for i in data.options.size():
                    item("option%d" % i, data.options[i][1], 172, 135 + i * 26, 296)
            elif data.get("phase") == "lobby":
                _lobby(seat, data)
            elif seat > 1 and data.get("phase") in ["host", "leader", "VIEWING_VICTORY", "VIEWING_DEFEAT", "VIEWING_CONCLUSION"]:
                item("host_choice", words("等待房主选择", "Waiting for host"), 235, 48, 170)
            elif data.has("turn") and not data.paused:
                _battle(seat, data)
    if note != "":
        item("notice", note, 147, 278, 346)
    for key in controls:
        if not shown.has(key):
            controls[key].hide()

func _lobby(seat, data):
    for i in 3:
        item("seat%d" % i, "%dP" % (i+1) if i+1 in data.online else "...", 205+i*96, 205, 38)
    if seat == 1:
        item("code", "UDP 39731 / " + data.code, 460, 63, 174)
        item("start", words("确认 · 选队长", "Choose leader"), 478, 151, 132, "start", 0, data.online.size() == 3)
        item("close", words("解散房间", "Close room"), 478, 181, 132, "leave")
    else:
        item("waiting", words("等待房主确认", "Waiting for host"), 478, 151, 132)
        item("count", "%d / 3" % data.online.size(), 478, 181, 132)
    item("prev", "<", 470, 109, 25, "cycle", -1)
    item("job", "%dP %s" % [seat, data.jobs[seat-1]], 495, 109, 109)
    item("next", ">", 604, 109, 25, "cycle", 1)

func _battle(seat, data):
    if seat == 1 and data.available.size() > 0:
        for slot in data.available:
            item("role%d" % slot, "%dP" % slot, 454 + 35 * slot, 220, 33, "pick", slot)
        item("delegate", words("确认", "Confirm") + " %dP" % data.candidate, 490, 245, 102, "delegate", data.candidate)
    elif data.owner > 0 and data.owner != seat:
        item("acting", words("行动中", "Moving") + " %dP" % data.owner, 490, 220, 102)
    elif seat > 1 and data.available.size() > 0:
        item("standby", words("房主选择中", "Host choosing"), 488, 220, 106)
        item("choice", "%dP" % data.candidate, 488, 245, 106)
    elif data.owner == seat:
        item("undo", words("取消", "Cancel"), 490, 270, 102, "cancel")
        if data.has("castable"):
            item("cast", words("施放卷轴", "Cast Scroll"), 490, 245, 102, "cast", 0, data.castable)
            return
        item("commit", words("确认行动", "Move"), 490, 245, 102, "move", int(data.hover), _can_move(data))
        for i in data.scroll_names.size():
            var title = data.scroll_names[i]
            if title != "":
                item("scroll%d" % i, title, 533, 64 + 24*i, 103, "scroll", i)
        if data.skills > 1:
            for i in int(data.skills):
                item("skill%d" % i, str(i+1), 490 + 34*i, 295, 32, "skill", i)

func _can_move(data) -> bool:
    return data.get("valid", false) and not data.paused

func pointer(event: InputEvent, data: Dictionary):
    if not data.has("tiles") or data.paused:
        return
    if not (event is InputEventMouseMotion or event is InputEventMouseButton):
        return
    var clicked = event is InputEventMouseButton
    if clicked and (event.pressed or event.button_index != MOUSE_BUTTON_LEFT):
        return
    for button in controls.values():
        if button.visible and button.get_global_rect().has_point(event.position):
            return
    var closest := -1
    var best := 1.05
    for i in data.tiles.size():
        var point = data.tiles[i]
        var distance := absf(event.position.x - point[0]) / 48 + absf(event.position.y - point[1]) / 24
        if distance < best:
            closest = i
            best = distance
    if closest < 0:
        return
    queued_epoch = int(data.epoch)
    queued_tile = closest
    if clicked and closest == data.hover and _can_move(data):
        queued_tile = -1
        action.emit("move", closest)

func flush_hover(data, slot):
    if queued_tile < 0 or Time.get_ticks_msec() < target_at:
        return
    if data.get("owner") == slot and data.epoch == queued_epoch and data.hover != queued_tile and not data.paused:
        target_at = Time.get_ticks_msec() + 45
        action.emit("hover", queued_tile)
    queued_tile = -1
