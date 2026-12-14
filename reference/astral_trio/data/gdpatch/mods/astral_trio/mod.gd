extends Node

const Camp = preload("res://gdpatch/mods/astral_trio/camp.gd")
const Guest = preload("res://gdpatch/mods/astral_trio/guest.gd")
const Room = preload("res://gdpatch/mods/astral_trio/room.gd")
const BattleLink = preload("res://gdpatch/mods/astral_trio/battle.gd")
const PanelUI = preload("res://gdpatch/mods/astral_trio/panel.gd")
const State = GameState.StateId
const Dashboard = preload("res://gdpatch/mods/astral_trio/dashboard.gd")

var panel := PanelUI.new()
var battle := BattleLink.new()
var room: Room
var pending_preview := {}
var preview_at := 0
var closing_room: Room
var dashboard := Dashboard.new()
var open_control_page := Callable(OS, "shell_open")
var picker: TeamBuildingScene
var lobby_portraits := {}
var mode := ""
var state := {}
var note := ""
var note_until := 0
var guest: Guest
var camp_digest := ""
var campaign := {}
var pending_scene: BattleScene
var start_data := {}
var settle_after := 0
var online := []
var abort_reason := ""
var prior := ""
var old_mouse := Input.MOUSE_MODE_HIDDEN
var frozen := false
var original_pause := false

func _ready():
    process_mode = Node.PROCESS_MODE_ALWAYS
    # Read menu visibility after HudHeader has polled the shortcuts this frame.
    process_priority = 1
    add_to_group("astral_trio")
    add_child(panel)
    panel.action.connect(_action)
    battle.host_action.connect(_action)
    get_tree().node_added.connect(_node_added)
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

func _lock_picker(value: bool, can_choose := false):
    lobby_portraits.clear()
    if not is_instance_valid(picker):
        return
    var marked = value or (room != null and room.locked)
    picker.team_building_instructions_label.visible = not marked and not picker._is_selecting_leader
    picker.set_process(not value)
    picker.confirm_button.visible = not value
    picker.randomize_button.visible = not value and not picker._is_selecting_leader
    var own_column: RoleSelectionColumn
    if can_choose and room and room.seat in [1, 2, 3] and not room.locked:
        own_column = picker.role_columns[room.seat - 1]
    for col in picker.role_columns:
        col.set_process(not value)
        for index in col.unit_list.size():
            var button = col.champion_buttons[index]
            if col == own_column and Player.has_unlocked(col.unit_list[index].job):
                lobby_portraits[button] = index
            var connected = button.enablement_changed.is_connected(_keep_portrait_locked)
            if value:
                if not connected:
                    button.enablement_changed.connect(_keep_portrait_locked)
                button.is_enabled = lobby_portraits.has(button)
            elif connected:
                button.enablement_changed.disconnect(_keep_portrait_locked)
        if not value:
            col.update_button_visual_state()

func _keep_portrait_locked(button: InteractiveControl, enabled: bool):
    # Native redraws can re-enable unlocked choices in another seat.
    if enabled and not lobby_portraits.has(button):
        button.is_enabled = false

func _open():
    room = Room.new()
    room.request.connect(_request)
    room.snapshot.connect(_received)
    room.command.connect(_play)
    room.preview.connect(_remote_preview)
    room.control.connect(_control)
    room.failed.connect(_abort)
    room.released.connect(_sync)
    room.changed.connect(_membership)
    room.ended.connect(_stop)

func _host():
    if closing_room:
        closing_room.destroy()
        closing_room = null
    _open()
    if room.host() != OK:
        _stop("UDP %d unavailable" % room.server_port if room.server_port else "Invalid astral_trio_server.json")
        return
    _freeze(false)
    online = [1]
    mode = "room"
    _lobby()
    if not dashboard.start_room(room.code):
        _message(panel.words("房主控制页不可用", "Local control panel unavailable"))
    elif open_control_page.call(Dashboard.ORIGIN) != OK:
        _message(panel.words("请在浏览器打开控制页", "Open the control panel in a browser"))
    print("[astral_trio] hosting on 127.0.0.1:", room.server_port)

func _lobby():
    room.locked = false
    _lock_picker(true, true)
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
        _freeze(false)
        guest = Guest.new()
        guest.enter(get_tree().current_scene.game_state_machine)
        return
    online = [1] + room.join_ids.values()
    room.broadcast({"state": {"online": online}})
    if room.locked and room.join_ids.size() < 2:
        _message(panel.words("房主接管", "1P takeover"))
    prior = ""
    _sync()

func _stop(reason := ""):
    if room:
        printerr("[astral_trio] close seat=", room.seat, " phase=", state.get("phase", mode),
            " step=", room.sequence, " action=", room.active.get("action", "-"),
            " at=", Time.get_ticks_msec(), " reason=", reason.left(120).replace("\n", " "))
    lobby_portraits.clear()
    dashboard.clear_room()
    if room:
        room.close(reason)
        if room.socket:
            closing_room = room
        room = null
    battle.detach()
    if guest:
        guest.leave()
        Input.mouse_mode = old_mouse
        guest = null
        picker = null
    pending_scene = null
    pending_preview = {}
    start_data.clear()
    camp_digest = ""
    campaign = {}
    abort_reason = ""
    _freeze(false)
    if is_instance_valid(picker) and not picker._is_confirming:
        _lock_picker(false)
    state = {}
    prior = ""
    mode = ""
    if reason != "":
        _message(reason)

func _exit_tree():
    dashboard.close()
    if closing_room:
        closing_room.destroy()
    if room:
        room.close()
        room.destroy()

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
        "hover", "skill", "scroll", "unscroll":
            if room and not room.waiting and room.active.is_empty() and battle.preview(kind, room.seat, value):
                pending_preview = battle.intent(kind, value)
                _sync()
        _:
            if room and room.active.is_empty() and not room.waiting:
                var args = {}
                if kind in ["move", "cast"]:
                    args = battle.intent(kind, value)
                    if args.is_empty():
                        return
                pending_preview = {}
                room.submit(room.sequence, kind, value, args)

func _remote_preview(sender: int, msg: Dictionary):
    if not is_instance_valid(battle.machine) or sender == room.seat or room.waiting:
        return
    if not battle.show_preview(sender, msg):
        return
    room.received_preview = int(msg.serial)
    if room.seat == 1:
        room.send_preview(msg, sender)

func _control(op: Dictionary):
    pending_preview = {}
    if not battle.set_control(op):
        _abort("Control update failed")

func _cycle(slot, direction):
    var col = picker.role_columns[slot-1]
    var index = col.unit_list.find(col.selected_unit)
    for i in col.unit_list.size():
        index = posmod(index + direction, col.unit_list.size())
        if Player.has_unlocked(col.unit_list[index].job):
            _choose_portrait(slot, index)
            break

func _choose_portrait(slot: int, index: int):
    # The server looks up the index in the sender's column.
    var col = picker.role_columns[slot - 1]
    if index < 0 or index >= col.unit_list.size():
        return
    var unit = col.unit_list[index]
    if unit == col.selected_unit or not Player.has_unlocked(unit.job):
        return
    col.selected_unit = unit
    if slot != 1:
        picker.context.units.selected_unit = picker.role_columns[0].selected_unit

func _request(slot, msg):
    if not (msg.get("value") is float or msg.get("value") is int) or not msg.get("action") is String:
        return
    if absf(msg.value) > 10000 or msg.value != int(msg.value):
        return
    var value := int(msg.value)
    if not room.locked and is_instance_valid(picker):
        if msg.action == "cycle" and abs(value) == 1:
            _cycle(slot, value)
        elif msg.action == "portrait":
            _choose_portrait(slot, value)
        elif slot == 1 and msg.action == "start" and room.lobby_ready():
            room.locked = true
            _lock_picker(false)
            picker.on_confirm_button_pressed(picker.confirm_button)
    elif (is_instance_valid(battle.machine) and msg.get("epoch") == room.sequence
            and msg.get("control") == room.control_id and room.active.is_empty() and not battle.blocked()):
        if msg.action == "pick":
            if slot == 1 and battle.available().has(value):
                battle.candidate = value
        elif msg.action in ["move", "cast", "next_turn", "delegate", "cancel", "target", "end_action"] and msg.get("args") is Dictionary:
            if msg.action == "delegate" and value != battle.candidate:
                return
            var op := {"action": msg.action, "seat": slot, "value": value, "rng": BattleLink.random_state(), "online": online, "args": msg.args}
            if _apply(op):
                if msg.action in ["delegate", "cancel", "target", "end_action"]:
                    op.owner = battle.owner
                    op.assigned = battle.assigned
                    room.assign(op)
                else:
                    room.begin(op)
    _sync()

func _sync():
    if not room:
        return
    if is_instance_valid(battle.machine):
        if battle.owner > 1 and not online.has(battle.owner) and room.active.is_empty():
            battle.owner = 1
        state = battle.record()
        state.online = online
        state.epoch = room.sequence
        state.candidate = battle.candidate
        state.paused = battle.blocked() or not room.active.is_empty() or room.waiting != 0
        if not state.paused:
            battle.add_controls(state)
        return
    if guest:
        return
    # The finish command already supplies the guest results screen. A generic
    # waiting update in the same poll would immediately replace it.
    if room.locked and campaign.get("stage") == "finish":
        state = {"phase": "results", "online": online}
        return
    var data := {"phase": "host", "online": online}
    if not room.locked and is_instance_valid(picker):
        data.phase = "lobby"
        data.code = room.code
        data.jobs = []
        data.job_ids = []
        data.unlocks = Player.profile.new_achievements.keys() + Player.profile.past_achievements.keys()
        for col in picker.role_columns:
            data.jobs.append(col.selected_unit.job.tr_name())
            data.job_ids.append(col.selected_unit.job.id)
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
    if not room.locked:
        state = data.duplicate()
        state.ready = room.lobby_ready()

func _received(data):
    online = data.online.map(func(slot): return int(slot))
    data.online = online
    if not data.has("phase"):
        # A leave and the host's next action can arrive in the same ENet poll.
        # Resolve the new owner before checking that action's seat.
        _sync()
        return
    state = data
    if state.phase == "lobby":
        guest.lobby(data)
        picker = guest.picker
        _lock_picker(true, true)
        picker.context.units.selected_unit = picker.role_columns[room.seat-1].selected_unit
    elif is_instance_valid(picker) and not lobby_portraits.is_empty():
        _lock_picker(true)

func _input(event):
    if room and room.seat > 0 and event.is_action(AstraInput.DIGITAL_ACTION_RESET_TURN):
        get_viewport().set_input_as_handled()
        return
    if not panel.visible:
        return
    if mode == "join" and event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
        get_viewport().set_input_as_handled()
        _stop()
        return
    if room and room.seat > 1:
        if event is InputEventKey or event is InputEventJoypadButton:
            get_viewport().set_input_as_handled()
    if room and state.get("phase") == "lobby" and _pick_lobby_portrait(event):
        get_viewport().set_input_as_handled()
        return
    if room and battle.scroll_input.pointer(event):
        panel.queued_tile = -1
        get_viewport().set_input_as_handled()
        return
    if room and state.get("owner") == room.seat and room.active.is_empty():
        panel.pointer(event, state)

func _pick_lobby_portrait(event: InputEvent) -> bool:
    if not event is InputEventMouseButton or event.button_index != MOUSE_BUTTON_LEFT:
        return false
    for button in lobby_portraits:
        if not is_instance_valid(button) or not button.is_visible_in_tree() or not button.is_enabled:
            continue
        var point = button.get_global_transform_with_canvas().affine_inverse() * event.position
        if Rect2(Vector2.ZERO, button.size).has_point(point):
            if not event.pressed:
                _action("portrait", lobby_portraits[button])
            return true
    return false

func _node_added(node: Node):
    if not room or room.seat != 1 or not room.locked or not node is BattleScene:
        return
    # Capture before initialize_battle_scenario consumes any random numbers.
    var gsm = get_tree().current_scene.game_state_machine
    if node.get_parent() != gsm.controller:
        return
    pending_scene = node
    start_data = {"action": "open", "run": Player.run_state.get_persisted_data_dictionary().duplicate(true),
        "instant": gsm.controller.is_in_battle, "rng": BattleLink.random_state(), "online": online}

func _abort(reason: String):
    abort_reason = reason

func _apply(op) -> bool:
    if not is_instance_valid(battle.machine):
        return false
    if BattleLink.random_state() != op.rng:
        _abort("Random state mismatch")
        return false
    BattleLink.restore_random(op.rng)
    var seats = op.online.map(func(slot): return int(slot))
    if not battle.apply(op.action, int(op.seat), int(op.value), seats, op.args):
        return false
    settle_after = Engine.get_process_frames() + 2
    return true

func _send_camp(stage: String, current = null):
    if not room.active.is_empty() or not Player.run_state:
        return
    var options = Camp.offers(current)
    var progress = Camp.progress(Player.run_state)
    var digest = Camp.digest(progress, options)
    if digest == camp_digest and stage == campaign.get("stage"):
        return
    camp_digest = digest
    campaign = {"stage": stage, "progress": progress, "options": options}
    room.begin({"action": stage, "run": Player.run_state.get_persisted_data_dictionary(),
        "options": options, "rng": BattleLink.random_state()})
    room.completed(digest)

func _play(op: Dictionary):
    pending_preview = {}
    if op.action in ["camp", "finish"]:
        var run = PlayerRunState.new()
        if not run.load_persisted_data_dictionary(op.run):
            _abort("Could not load camp progress")
            return
        battle.detach()
        # Retain the last local battlefield behind the camp strip. The next
        # battle or the exit path owns teardown of the old scene.
        guest.wait_for_host()
        Player.run_state = run
        var progress = Camp.progress(run)
        campaign = {"stage": op.action, "progress": progress, "options": op.options}
        state = {"phase": op.action, "progress": progress, "options": op.options}
        room.completed(Camp.digest(progress, op.options))
    elif op.action == "open":
        battle.detach()
        if not guest.start(op):
            _abort("Could not load shared run")
            return
        picker = null
        lobby_portraits.clear()
        settle_after = Engine.get_process_frames() + 2
    elif not _apply(op):
        _abort("Could not apply step %d" % room.sequence)

func _battle_tick(scene):
    if not is_instance_valid(scene) or not is_instance_valid(scene.state_machine):
        return
    var machine = scene.state_machine
    if machine != battle.machine and machine._initialized:
        battle.attach(machine, guest != null)
        if guest:
            guest.isolate_rewards(machine)
    if not guest and pending_scene == scene and not start_data.is_empty():
        if not room.active.is_empty():
            return
        room.begin(start_data)
        start_data = {}
        pending_scene = null
        camp_digest = ""
    if not is_instance_valid(battle.machine):
        return
    battle.tick()
    if battle.protected:
        battle.scroll_input.tick(room, battle.owner, battle.blocked(), _action)
    if not pending_preview.is_empty() and Time.get_ticks_msec() >= preview_at:
        room.send_preview(pending_preview, room.seat)
        pending_preview = {}
        preview_at = Time.get_ticks_msec() + 45
    _sync()
    if room.active.is_empty() and not guest and not battle.outcome.is_empty():
        _send_camp("camp", machine._get_current_state())
        return
    if room.active.is_empty() or room.checks.has(room.seat):
        return
    if Engine.get_process_frames() < settle_after or not battle.settled():
        return
    var record = battle.outcome if not battle.outcome.is_empty() else battle.record()
    var digest = JSON.stringify(record).sha256_text()
    room.completed(digest)

func _process(_delta):
    if closing_room and closing_room.drain():
        closing_room = null
    var root = get_tree().current_scene
    if not root or not root.get("game_state_machine"):
        return
    var gsm = root.game_state_machine
    var current = gsm._states[gsm._current_state]
    var now := Time.get_ticks_msec()
    if room:
        room.poll()
    if not abort_reason.is_empty():
        var reason = abort_reason
        var is_host = room and room.seat == 1
        _stop(reason)
        if is_host and gsm._current_state != State.MAIN_MENU:
            gsm.fire(GameState.EventId.QUIT_TO_MENU)
        return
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
        if current is GameState_FightingBattle:
            _battle_tick(current._battle_scene)
        else:
            if current is GameState_EndMenu:
                if not room.active.is_empty() and not battle.outcome.is_empty():
                    room.completed(JSON.stringify(battle.outcome).sha256_text())
                _send_camp("finish")
            _sync()
        room.release_if_ready()
    elif guest and not guest.waiting:
        _battle_tick(guest.scene)
    if frozen or guest:
        Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
    # The native route, Codex and settings draw below our CanvasLayer.
    # Keep processing the room but let those screens own the viewport.
    var header = gsm.controller.hud.header
    var covered = header.blocking_background.visible or header.map_button.map_background.is_visible_in_tree()
    if current is GameState_MainMenu and is_instance_valid(current._main_menu_screen):
        var menu = current._main_menu_screen
        covered = covered or menu.credits_overlay.visible or menu.abandon_run_overlay.visible
    panel.visible = guest != null or not covered
    if panel.visible and room and not room.waiting and room.active.is_empty() and battle.settled():
        panel.flush_hover(state, room.seat)
    var notice = note if now < note_until else ""
    if room:
        var missing = room.waiting_for_ack(now)
        if not missing.is_empty():
            notice = panel.words("等待 ", "Wait ") + missing
    panel.draw_ui(mode, room.seat if room else 0, state, notice, picker, battle.machine)
    dashboard.poll(state, _action)
