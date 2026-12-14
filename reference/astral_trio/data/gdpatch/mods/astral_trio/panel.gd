extends CanvasLayer

signal action(kind: String, value: int)
const Marker = preload("res://gdpatch/mods/astral_trio/seat_marker.gd")
# The board extends to x=560. Scroll prompts begin at y=242 and the
# header's last key glyph ends at y=49.
const RAIL = 564
const WIDTH = 72
var markers := []
var nearby_huds := []
var moved_huds := {}
var backdrop := ColorRect.new()
var dialog := Panel.new()
var accents := []
var controls := {}
var address := LineEdit.new()
var pin := LineEdit.new()
var input_guard := Control.new()
var shown := {}
var is_zh := false
var font: Font
var queued_tile := -1
var queued_epoch := -1
var clicked_tile := -1

func _ready():
    layer = 1024
    RenderingServer.frame_pre_draw.connect(_align)
    process_mode = Node.PROCESS_MODE_ALWAYS
    is_zh = TranslationServer.get_locale().begins_with("zh")
    font = load("res://assets/fonts/chinese/ChillDuanHeiSongMedium.otf") if is_zh else load("res://assets/fonts/body_font.tres")
    for slot in range(1, 4):
        var marker = Marker.new(slot)
        markers.append(marker)
        add_child(marker)
        accents.append(style("372337", Marker.COLORS[slot - 1]))
    backdrop.size = Vector2(640, 360)
    backdrop.color = Color("09060fc0")
    backdrop.hide()
    add_child(backdrop)
    dialog.add_theme_stylebox_override("panel", style("1b1323", "cb9656"))
    dialog.hide()
    add_child(dialog)
    input_guard.size = Vector2(640, 360)
    input_guard.hide()
    add_child(input_guard)
    for field in [address, pin]:
        field.add_theme_font_size_override("font_size", 12)
        field.add_theme_font_override("font", font)
        field.add_theme_color_override("font_color", Color("fff0cf"))
        field.add_theme_stylebox_override("normal", style("100d19","745135"))
        field.add_theme_stylebox_override("focus", style("1b1526","ffc964"))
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
    box.set_corner_radius_all(1)
    box.shadow_color = Color("100a16")
    box.shadow_offset = Vector2(0, 2)
    box.shadow_size = 1
    return box

func item(key: String, title: String, x: int, y: int, w: int, command := "", value := 0, enabled := true, height := 22):
    var button: Button = controls.get(key)
    if not button:
        button = Button.new()
        button.name = key
        button.focus_mode = Control.FOCUS_NONE
        button.clip_text = true
        button.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
        button.add_theme_font_override("font", font)
        button.add_theme_font_size_override("font_size", 12)
        var tint = Marker.COLORS[value - 1] if key.begins_with("role") else Color("ffdc8c")
        button.add_theme_color_override("font_color", tint)
        button.add_theme_color_override("font_hover_color", Color("fff3ca"))
        button.add_theme_color_override("font_pressed_color", Color("fff6dd"))
        button.add_theme_color_override("font_disabled_color", Color("d6c3a3"))
        button.add_theme_color_override("font_outline_color", Color("150b16"))
        button.add_theme_constant_override("outline_size", 2)
        var primary = key in ["connect", "host", "multi", "start", "delegate"]
        var normal = style("553019", "f4b34d") if primary else style("251b2a", "946035")
        button.set_meta("normal", normal)
        button.add_theme_stylebox_override("normal", normal)
        button.add_theme_stylebox_override("hover", style("614023", "ffdf81"))
        button.add_theme_stylebox_override("pressed", style("75411e", "ffdd94"))
        button.add_theme_stylebox_override("disabled", style("19131eee", "584036"))
        button.pressed.connect(func(): action.emit(button.get_meta("command"), button.get_meta("value")))
        add_child(button)
        controls[key] = button
    button.set_meta("command", command)
    button.set_meta("value", value)
    if button.text != title:
        button.text = title
        var point_size := 12
        while point_size > 9 and font.get_string_size(title, HORIZONTAL_ALIGNMENT_LEFT, -1, point_size).x > w - 6:
            point_size -= 1
        button.add_theme_font_size_override("font_size", point_size)
        button.tooltip_text = title if font.get_string_size(title, HORIZONTAL_ALIGNMENT_LEFT, -1, point_size).x > w - 6 else ""
    button.disabled = not enabled or command == ""
    button.mouse_filter = Control.MOUSE_FILTER_IGNORE if button.disabled else Control.MOUSE_FILTER_STOP
    button.position = Vector2(x, y)
    button.size = Vector2(w, height)
    button.show()
    shown[key] = true

func draw_ui(mode: String, seat: int, data: Dictionary, note: String, picker, machine):
    shown.clear()
    var joining = mode in ["join", "connecting"]
    var in_camp = mode == "room" and data.get("phase") in ["camp", "finish"]
    backdrop.visible = joining
    dialog.visible = joining or in_camp
    if joining:
        dialog.position = Vector2(158, 103)
        dialog.size = Vector2(324, 144)
    elif in_camp:
        var height = 34 + 22 * data.options.size()
        dialog.position = Vector2(154, 352 - height)
        dialog.size = Vector2(332, height)
    _markers(mode, data, picker, machine)
    address.visible = mode == "join"
    pin.visible = address.visible
    var choosing_team = mode == "multi" or (mode == "room" and data.get("phase") == "lobby")
    input_guard.visible = seat > 1 or joining or choosing_team
    if not data.has("tiles") or data.paused:
        queued_tile = -1
        clicked_tile = -1
    match mode:
        "menu":
            item("invite", words("加入游戏", "Join room"), 524, 324, 106, "join")
        "picker":
            item("multi", words("多人模式", "Multiplayer"), 480, 64, 128, "multi")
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
            if seat > 1 and data.get("phase") != "lobby":
                item("badge", "%dP" % seat, RAIL, 55, 23, "", 0, true, 19)
                item("leave", words("离开", "Leave"), RAIL + 26, 55, 46, "leave", 0, true, 19)
            if in_camp:
                var progress = data.progress
                var heading = words("等待房主选择", "Host choosing")
                if data.phase == "finish":
                    heading = words("胜利", "Victory") if progress.won else words("战败", "Defeat")
                var top = int(dialog.position.y) + 6
                item("camp", heading, 160, top, 128)
                item("progress", "Lv. %d     EXP %d     %s %d" % [progress.level + 1, progress.xp, words("战斗", "Battles"), progress.completed], 292, top, 188)
                for i in data.options.size():
                    item("option%d" % i, data.options[i][1], 160, top + 25 + i * 22, 320, "", 0, true, 19)
            elif data.get("phase") == "lobby":
                _lobby(seat, data)
            elif seat > 1 and data.get("phase") in ["host", "leader", "VIEWING_VICTORY", "VIEWING_DEFEAT", "VIEWING_CONCLUSION"]:
                if data.has("turn"):
                    item("summary", words("结算中", "Results"), RAIL, 101, WIDTH)
                else:
                    item("host_choice", words("等待房主选择", "Waiting for host"), 476, 112, 152)
            elif data.has("turn") and not data.paused:
                _battle(seat, data)
    if note != "":
        if data.has("turn") and seat == 1:
            item("notice", note, RAIL, 55, WIDTH, "", 0, true, 19)
        else:
            item("notice", note, 147, 256 if joining else 54, 346)
    for key in controls:
        if not shown.has(key):
            controls[key].hide()

func _lobby(seat, data):
    if seat == 1:
        item("code", words("房间码 ", "Room code ") + data.code, 468, 61, 160)
        item("start", words("确认 · 选队长", "Choose leader"), 478, 148, 132, "start", 0, data.get("ready", false))
        item("close", words("解散房间", "Close room"), 478, 179, 132, "leave")
    else:
        item("waiting", words("等待房主确认", "Waiting for host"), 478, 151, 132)
        item("leave", words("离开房间", "Leave room"), 478, 179, 132, "leave")
    item("count", "%d / 3" % data.online.size(), 516, 209, 56)
    item("prev", "<", 465, 106, 24, "cycle", -1)
    item("job", "%dP %s" % [seat, data.jobs[seat-1]], 493, 106, 108)
    item("next", ">", 605, 106, 24, "cycle", 1)

func _battle(seat, data):
    if seat == 1 and data.available.size() > 0:
        var start = RAIL + (3 - data.available.size()) * 13
        for i in data.available.size():
            var slot = data.available[i]
            var key = "role%d" % slot
            item(key, "%dP" % slot, start + 25*i, 184, 22, "pick", slot)
            var button = controls[key]
            var border = accents[slot - 1] if slot == data.candidate else button.get_meta("normal")
            button.add_theme_stylebox_override("normal", border)
        item("delegate", words("确认", "Confirm") + " %dP" % data.candidate, RAIL, 211, WIDTH, "delegate", data.candidate)
    elif data.owner > 0 and data.owner != seat:
        item("acting", "%dP " % data.owner + words("行动中", "acting"), RAIL, 211, WIDTH)
    elif seat > 1 and data.available.size() > 0:
        item("standby", words("房主选择中", "Host picking"), RAIL, 211, WIDTH)
    elif data.owner == seat and data.phase in ["NOTHING", "PLAYER_SKILL_TARGETING", "SPELL_PREVIEWING"]:
        item("end_action", words("结束行动", "End action"), RAIL, 211, WIDTH, "end_action")
        if data.get("can_target", false):
            item("target", words("选择行动", "Target"), RAIL, 185, WIDTH, "target", 0, true, 21)
        if data.has("skill"):
            item("undo", words("取消选择", "Cancel"), RAIL, 185, WIDTH, "cancel", 0, true, 21)
        if data.get("skills", 0) > 1:
            var count = int(data.skills)
            var width := floori(float(WIDTH + 3) / count) - 3
            for i in count:
                item("skill%d" % i, str(i+1), RAIL + (width+3)*i, 164, width, "skill", i, true, 18)

func _markers(mode, data, picker, machine):
    var placed := []
    nearby_huds.clear()
    if (mode == "room" and data.get("phase") in ["lobby", "leader", "host"]
            and is_instance_valid(picker) and not picker._is_confirming):
        for i in 3:
            if i+1 in data.online:
                var sprite = picker.role_columns[i].selected_unit.sprite
                var marker = markers[i]
                marker.place(sprite)
                marker.modulate = Color.WHITE
                placed.append(marker)
    elif mode == "room" and data.get("phase") in ["NOTHING", "PLAYER_SKILL_TARGETING"] and is_instance_valid(machine):
        var choosing = data.owner > 0 or not data.available.is_empty()
        if choosing and not machine.get_tree().paused and not machine.hud.header.blocking_background.visible:
            _battle_markers(machine, data, placed)
    for marker in markers:
        if not marker in placed:
            marker.clear()
    _align()

func _battle_markers(machine, data, placed):
    nearby_huds.assign(machine.hud._unit_to_hud_map.values())
    for unit in machine.context.units.get_champions():
        var slot = GameData.CHAMPION_ROLES.find(unit.job.role) + 1
        var hud = machine.hud._unit_to_hud_map.get(unit)
        if not slot or not unit.is_alive or not hud or not hud.is_visible_in_tree():
            continue
        if data.owner > 0 and data.assigned != slot:
            continue
        var marker = markers[slot - 1]
        marker.place(unit.sprite, hud.ready_arrow_sprite)
        marker.modulate = Color.WHITE if data.owner > 0 or slot in data.available else Color("a5a0a7")
        placed.append(marker)

func _restore_huds():
    for hud in moved_huds:
        if is_instance_valid(hud):
            hud.position = moved_huds[hud]
    moved_huds.clear()

func _align():
    _restore_huds()
    if not visible:
        return
    for marker in markers:
        if not marker.visible:
            continue
        marker.follow()
        # Keep the arrow centered. A unit one row behind can have its HP bar
        # directly over this head. Move only that readout until the gap opens.
        var bounds = marker.get_global_rect().grow(2)
        for hud in nearby_huds:
            if not is_instance_valid(hud) or not hud.health_bar.is_visible_in_tree():
                continue
            var bar = hud.health_bar
            var rect = bar.get_global_transform_with_canvas() * Rect2(Vector2.ZERO, bar.size)
            if bounds.intersects(rect):
                if not moved_huds.has(hud):
                    moved_huds[hud] = hud.position
                var left = bounds.position.x - rect.end.x
                var right = bounds.end.x - rect.position.x
                hud.position.x += floorf(left) if absf(left) < right else ceilf(right)

func _exit_tree():
    _restore_huds()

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
    if closest < 0 or clicked_tile >= 0:
        return
    queued_epoch = int(data.epoch)
    queued_tile = closest
    if clicked:
        clicked_tile = closest

func flush_hover(data, slot):
    if queued_tile < 0:
        return
    if data.get("owner") != slot or data.epoch != queued_epoch or data.paused:
        queued_tile = -1
        clicked_tile = -1
        return
    if data.hover != queued_tile:
        action.emit("hover", queued_tile)
        return
    if clicked_tile >= 0 and _can_move(data):
        action.emit("move", clicked_tile)
    clicked_tile = -1
    queued_tile = -1
