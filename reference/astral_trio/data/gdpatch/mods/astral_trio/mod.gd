extends Node

const Room = preload("res://gdpatch/mods/astral_trio/room.gd")
const BattleLink = preload("res://gdpatch/mods/astral_trio/battle.gd")
const PanelUI = preload("res://gdpatch/mods/astral_trio/panel.gd")
const State = GameState.StateId
const Dashboard = preload("res://gdpatch/mods/astral_trio/dashboard.gd")

var panel := PanelUI.new()
var battle := BattleLink.new()
var room: Room
var dashboard: Dashboard
var picker: TeamBuildingScene
var mode := ""
var state := {}
var note := ""
var note_until := 0
var next_frame := 0
var last_render := -1
var next_snapshot := 0
var prior := ""
var old_mouse := Input.MOUSE_MODE_HIDDEN
var frozen := false
var original_pause := false

func _ready():
    process_mode = Node.PROCESS_MODE_ALWAYS
    add_to_group("astral_trio")
    add_child(panel)
    panel.action.connect(_action)
    print("[astral_trio] loaded")

func _freeze(value: bool):
    if value == frozen:
        return
    frozen = value
    if value:
        original_pause = get_tree().paused
        old_mouse = Input.mouse_mode
        get_tree().paused = true
        Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
    else:
        get_tree().paused = original_pause
        Input.mouse_mode = old_mouse
        AstraInput.flush_input_states()

func _message(text: String):
    note = text
    note_until = Time.get_ticks_msec() + 4200

func _lock_picker(value: bool):
    if not is_instance_valid(picker):
        return
    picker.set_process(not value)
    picker.confirm_button.visible = not value
    picker.randomize_button.visible = not value and not picker._is_selecting_leader
    for col in picker.role_columns:
        col.set_process(not value)
        for button in col.champion_buttons:
            button.set_process(not value)
            button.is_enabled = not value

func _open():
    room = Room.new()
    room.request.connect(_request)
    room.snapshot.connect(_received)
    room.picture.connect(panel.display_image)
    room.changed.connect(_membership)
    room.ended.connect(_stop)

func _host():
    _open()
    if room.host() != OK:
        _stop("UDP 39731 unavailable")
        return
    _freeze(false)
    last_render = -1
    dashboard = Dashboard.new()
    if not dashboard.start():
        _message("Local control panel unavailable")
    mode = "room"
    _lobby()
    print("[astral_trio] hosting on 127.0.0.1:", Room.PORT)

func _lobby():
    room.locked = false
    _lock_picker(true)
    for col in picker.role_columns:
        if not Player.has_unlocked(col.selected_unit.job):
            _cycle(picker.role_columns.find(col)+1, 1)
    picker.context.units.selected_unit = picker.role_columns[0].selected_unit
    _sync()

func _join():
    var parts := panel.address.text.strip_edges().split(":")
    if (parts.size() != 2 or parts[0].is_empty() or not parts[1].is_valid_int()
            or int(parts[1]) < 1 or int(parts[1]) > 65535 or panel.pin.text.length() != 8):
        _message(panel.words("请输入 域名:端口 和 8 位房间码", "Enter hostname:port and 8-character code"))
        return
    _open()
    mode = "connecting"
    note = ""
    if room.join(parts[0], int(parts[1]), panel.pin.text) != OK:
        _stop("Connection failed")

func _membership():
    if room.seat > 1:
        mode = "room"
        panel.pin.clear()
        return
    if battle.remote and not room.members.values().has(battle.owner):
        battle.reclaim()
    if room.locked and room.members.size() < 2:
        _message(panel.words("玩家离线，房主接管", "Disconnected seat goes to 1P"))
    prior = ""
    _sync()

func _stop(reason := ""):
    if dashboard:
        dashboard.close()
        dashboard = null
    if room:
        room.close()
        room = null
    battle.detach()
    _freeze(false)
    if is_instance_valid(picker) and not picker._is_confirming:
        _lock_picker(false)
    state = {}
    prior = ""
    mode = ""
    if reason != "":
        _message(reason)

func _exit_tree():
    if dashboard:
        dashboard.close()
    if room:
        room.close()

func _action(kind: String, value := 0):
    match kind:
        "multi":
            _lock_picker(true)
            mode = "multi"
        "join":
            _freeze(true)
            mode = "join"
        "host":
            _host()
        "connect":
            _join()
        "back", "leave":
            _stop()
        _:
            if room:
                room.submit(int(state.get("epoch", 0)), kind, value)

func _cycle(slot, direction):
    var col = picker.role_columns[slot-1]
    var index = col.unit_list.find(col.selected_unit)
    for i in col.unit_list.size():
        index = posmod(index + direction, col.unit_list.size())
        if Player.has_unlocked(col.unit_list[index].job):
            col.selected_unit = col.unit_list[index]
            break

func _request(slot, msg):
    if not (msg.get("value") is float or msg.get("value") is int) or not msg.get("action") is String:
        return
    if absf(msg.value) > 10000 or msg.value != int(msg.value):
        return
    var value := int(msg.value)
    if not room.locked and is_instance_valid(picker):
        if msg.action == "cycle" and abs(value) == 1:
            _cycle(slot, value)
        elif slot == 1 and msg.action == "start" and room.members.size() == 2:
            room.locked = true
            _lock_picker(false)
            picker.on_confirm_button_pressed(picker.confirm_button)
    elif is_instance_valid(battle.machine) and msg.get("epoch") == battle.epoch:
        battle.handle(slot, msg.action, value, room.members.values())
    _sync()

func _sync():
    var data := {"phase": "host", "online": [1] + room.members.values()}
    if not room.locked and is_instance_valid(picker):
        data.phase = "lobby"
        data.code = room.code
        data.jobs = []
        data.unlocked = []
        for col in picker.role_columns:
            data.jobs.append(col.selected_unit.job.tr_name())
            for unit in col.unit_list:
                if Player.has_unlocked(unit.job):
                    data.unlocked.append(unit.job.id)
    elif is_instance_valid(battle.machine):
        data.merge(battle.snapshot(), true)
    elif is_instance_valid(picker) and picker._is_selecting_leader:
        data.phase = "leader"
    if Player.run_state:
        data.leader = Player.run_state.inventory.leader_index
        data.scrolls = []
        for spell in Player.run_state.inventory.spells:
            data.scrolls.append(spell.spell_data.id if spell != null and spell.spell_data != null else "")
    var signature := JSON.stringify(data)
    if signature != prior:
        prior = signature
        state = data
        room.publish(state)

func _received(data):
    state = data

func _input(event):
    if mode == "join" and event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
        get_viewport().set_input_as_handled()
        _stop()
        return
    if room and room.seat > 1:
        if event is InputEventKey or event is InputEventJoypadButton:
            get_viewport().set_input_as_handled()
        if state.get("owner") == room.seat:
            panel.pointer(event, state)

func _capture():
    # Refresh the exact target before tagging its image. A background window
    # can also stop drawing while the game continues to advance.
    if battle.remote or last_render == Engine.get_frames_drawn():
        RenderingServer.force_draw(false)
    last_render = Engine.get_frames_drawn()
    var image := get_viewport().get_texture().get_image()
    if image:
        if image.get_size() != Vector2i(640, 360):
            image.resize(640, 360)
        room.stream(image.save_jpg_to_buffer(0.82), state)

func _process(_delta):
    var root = get_tree().current_scene
    if not root or not root.get("game_state_machine"):
        return
    var gsm = root.game_state_machine
    var current = gsm._states[gsm._current_state]
    var now := Time.get_ticks_msec()
    if room:
        room.poll()
    if mode == "multi" and gsm._current_state != State.SELECTING_TEAM_MEMBERS:
        _stop()
    if mode in ["", "menu", "picker"]:
        mode = "menu" if gsm._current_state == State.MAIN_MENU else ""
        if current is GameState_SelectingTeamMembers:
            picker = current._team_member_select_scene
            if is_instance_valid(picker) and picker._is_initialized and not picker._is_confirming and not picker._is_selecting_leader:
                mode = "picker"
    elif room and room.seat == 1:
        if gsm._current_state == State.MAIN_MENU:
            _stop()
            return
        if current is GameState_SelectingTeamMembers:
            var scene = current._team_member_select_scene
            if is_instance_valid(scene) and scene._is_initialized and room.locked and not scene._is_selecting_leader and not scene._is_confirming:
                var tutorial = current._tutorial_view
                if not tutorial or not tutorial.is_showing:
                    picker = scene
                    _lobby()
        var machine = null
        if current is GameState_FightingBattle and is_instance_valid(current._battle_scene):
            machine = current._battle_scene.state_machine
        if machine != battle.machine:
            if machine and machine._initialized:
                battle.attach(machine)
            else:
                battle.detach()
        if is_instance_valid(battle.machine):
            battle.tick()
        if now >= next_snapshot:
            next_snapshot = now + 60
            _sync()
        if state.get("epoch") == battle.epoch or not state.has("turn"):
            dashboard.poll(state, _action)
        if now >= next_frame and not room.members.is_empty() and DisplayServer.get_name() != "headless":
            next_frame = now + 100
            _capture()
    if frozen:
        Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
    if room and room.seat > 1 and not room.waiting:
        panel.flush_hover(state, room.seat)
    panel.draw_ui(mode, room.seat if room else 0, state, note if now < note_until else "")
