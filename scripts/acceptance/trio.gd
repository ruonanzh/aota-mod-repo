extends Node

const DEFAULT_JOBS = ["TYRANT_JOB", "SORCERER_JOB", "GLADIATOR_JOB"]
const OTHER_JOBS = ["BASTION_JOB", "DRUID_JOB", "BUTCHER_JOB"]

var mod
var control_page_urls := []
var preview_probe := OS.get_environment("TRIO_PREVIEW")
var campaign := OS.get_environment("TRIO_CAMPAIGN")
var gsm
var role := int(OS.get_environment("TRIO_ROLE"))
var out := OS.get_environment("TRIO_OUT") + "/"
var combo := OS.get_environment("TRIO_COMBO") == "1"
var idle_test := OS.get_environment("TRIO_IDLE") == "1"
var resume_test := OS.get_environment("TRIO_RESUME") == "1"
var outage := OS.get_environment("TRIO_OUTAGE") == "1"
var edge := OS.get_environment("TRIO_EDGE") == "1"
var failure := OS.get_environment("TRIO_FAILURE")
var address := "127.0.0.1:" + OS.get_environment("TRIO_PORT")

func _ready():
    process_mode = Node.PROCESS_MODE_ALWAYS
    await get_tree().create_timer(0.8).timeout
    mod = get_tree().get_first_node_in_group("astral_trio")
    gsm = get_tree().current_scene.game_state_machine
    var layout = OS.get_environment("TRIO_LAYOUT")
    if not layout.is_empty():
        var check = load(layout).new()
        add_child(check)
        check.mod = mod
    printerr("OBS ready ", role, " ", mod, " ",mod.mode)
    get_window().mode = Window.MODE_WINDOWED
    get_window().size = Vector2i(640, 360)
    get_window().position = [Vector2i(15, 65), Vector2i(690, 65), Vector2i(60, 480)][role-1]
    if role == 1:
        mod.open_control_page = record_control_page_open
        await host()
    else:
        await guest()

func fail(reason):
    printerr("CHECK FAIL ", reason)
    get_tree().quit(1)

func press(key):
    var b = mod.panel.controls.get(key)
    if not b or not b.visible or b.disabled:
        fail("button " + key)
        return
    click(b.get_global_rect().get_center())

func motion(point):
    var event = InputEventMouseMotion.new()
    event.position = point
    event.global_position = point
    get_viewport().push_input(event, true)

func click(point):
    motion(point)
    for down in [true, false]:
        var event = InputEventMouseButton.new()
        event.position = point
        event.global_position = point
        event.pressed = down
        event.button_index = MOUSE_BUTTON_LEFT
        get_viewport().push_input(event, true)

func key_event(code, down):
    var event = InputEventKey.new()
    event.keycode = code
    event.physical_keycode = code
    event.pressed = down
    Input.parse_input_event(event)
    Input.flush_buffered_events()
    for i in 4:
        await get_tree().process_frame

func picker_selection():
    return mod.picker.role_columns.map(func(col): return col.selected_unit.job.id)

func picker_enablement():
    return mod.picker.role_columns.map(func(col):
        return col.champion_buttons.map(func(button): return button.is_enabled))

func picker_positions():
    return mod.picker.role_columns.map(func(col): return col.champion_buttons[0].get_parent().position)

func check_locked_picker(own_seat := 0):
    var previous = picker_selection()
    var active = mod.picker.context.units.selected_unit
    for slot in mod.picker.role_columns.size():
        var col = mod.picker.role_columns[slot]
        # Native redraws must preserve the lobby's permitted choices.
        col.update_button_visual_state()
        for i in col.unit_list.size():
            var button = col.champion_buttons[i]
            var allowed = slot + 1 == own_seat and Player.has_unlocked(col.unit_list[i].job)
            if button.is_enabled != allowed:
                fail("wrong multiplayer portrait permissions")
                return false
            if not allowed:
                click(button.get_global_transform_with_canvas() * (button.size / 2))
                await get_tree().process_frame
    if not mod.panel.input_guard.visible or picker_selection() != previous or mod.picker.context.units.selected_unit != active:
        fail("multiplayer portrait click changed the selection")
        return false
    return true

func check_picker_round_trip():
    var enabled = picker_enablement()
    var positions = picker_positions()
    var roles = picker_selection()
    if not enabled.any(func(group): return group.has(false)) or not enabled.any(func(group): return group.has(true)):
        fail("picker test needs both unlocked and locked champions")
        return false
    for attempt in 2:
        press("multi")
        await get_tree().process_frame
        await get_tree().process_frame
        if picker_positions() != positions:
            fail("multiplayer portrait grid moved")
            return false
        if mod.picker.confirm_button.visible or mod.picker.randomize_button.visible:
            fail("native confirmation shown in multiplayer menu")
            return false
        if not await check_locked_picker():
            return false
        press("back")
        await get_tree().process_frame
        await get_tree().process_frame
        if picker_enablement() != enabled or picker_selection() != roles or picker_positions() != positions:
            fail("return changed the solo picker")
            return false
        if not mod.picker.confirm_button.visible or not mod.picker.randomize_button.visible:
            fail("native controls not restored")
            return false
    printerr("OBS picker two round trips restored native locks and grid")
    return true

func wait_for_lobby_flag(stage):
    write_flag(stage + str(role), "ok")
    var deadline = Time.get_ticks_msec() + 7000
    while not [1, 2, 3].all(func(seat): return FileAccess.file_exists(out + stage + str(seat))):
        if not mod.room or Time.get_ticks_msec() > deadline:
            fail("waiting for lobby " + stage)
            return false
        await get_tree().process_frame
    return true

func choose_lobby_jobs(jobs, stage):
    var column = mod.picker.role_columns[role - 1]
    var selected = column.unit_list.find_custom(func(unit): return unit.job.id == jobs[role - 1])
    if selected < 0:
        fail("test champion missing")
        return false
    var button = column.champion_buttons[selected]
    click(button.get_global_transform_with_canvas() * (button.size / 2))
    var deadline = Time.get_ticks_msec() + 7000
    while picker_selection() != jobs or mod.state.get("job_ids", []) != jobs or mod.room.waiting:
        if not mod.room or Time.get_ticks_msec() > deadline:
            fail("portrait choices did not reach all seats in " + stage)
            return false
        await get_tree().process_frame
    if not await wait_for_lobby_flag(stage):
        return false
    printerr("OBS lobby synchronized ", stage, " ", picker_selection())
    return true

func check_lobby_portraits():
    var deadline = Time.get_ticks_msec() + 7000
    while mod.state.get("online", []).size() != 3:
        if not mod.room or Time.get_ticks_msec() > deadline:
            fail("lobby did not fill")
            return false
        await get_tree().process_frame
    if role == 1:
        var label = mod.panel.controls.code.text
        if label != mod.panel.words("房间码 ", "Room code ") + mod.room.code or mod.room.code.length() != 8:
            fail("room code label")
            return false
    if not await check_locked_picker(role):
        return false
    var before = picker_selection()
    var col = mod.picker.role_columns[role - 1]
    var locked = col.unit_list.find_custom(func(unit): return not Player.has_unlocked(unit.job))
    if locked < 0:
        fail("picker test needs a locked own champion")
        return false
    mod._action("portrait", locked)
    if mod.room.waiting:
        fail("portrait used a request receipt")
        return false
    if not mod.room or picker_selection() != before:
        fail("server accepted a locked champion")
        return false
    if not await wait_for_lobby_flag("locked"):
        return false
    if not await choose_lobby_jobs(DEFAULT_JOBS, "default"):
        return false
    if not await choose_lobby_jobs(OTHER_JOBS, "changed"):
        return false
    return await choose_lobby_jobs(DEFAULT_JOBS, "restored")

func check_shortcuts():
    # Only one of the three test windows can have OS focus at a time.
    var focus = AstraInput._is_game_window_focused
    AstraInput._is_game_window_focused = true
    var header = gsm.controller.hud.header
    var machine = mod.battle.machine
    var before = mod.battle.record()
    var sequence = mod.room.sequence
    for i in 2:
        await key_event(KEY_M, true)
        if header.map_button.map_background.visible != (role == 1):
            return fail("M seat permission")
        await key_event(KEY_M, false)
        if header.map_button.map_background.visible:
            return fail("map stayed open")
        await key_event(KEY_ESCAPE, true)
        await key_event(KEY_ESCAPE, false)
        if header.options_box.visible != (role == 1):
            return fail("Escape seat permission")
        await key_event(KEY_ESCAPE, true)
        await key_event(KEY_ESCAPE, false)
        if header.blocking_background.visible:
            return fail("menu stayed open")
        await key_event(KEY_R, true)
        await key_event(KEY_R, false)
    AstraInput._is_game_window_focused = focus
    var reset = header.reset_turn_button
    if reset.is_enabled or reset.is_visible_in_tree() or machine.context.battle.can_restart_turn:
        return fail("multiplayer reset available")
    reset.press()
    mod._action("restart")
    await get_tree().create_timer(0.25).timeout
    if not mod.room or mod.room.sequence != sequence or mod.battle.machine != machine or before != mod.battle.record():
        return fail("shortcut changed the battle")
    printerr("OBS shortcuts ", role, "P map/options=", role == 1, " reset blocked, step=", sequence)

func settle_scroll():
    # Give the input adapter time to submit, then wait for the room to
    # release the command, including any ENet retransmissions.
    var deadline = Time.get_ticks_msec() + 5000
    for i in 3:
        await get_tree().process_frame
    while mod.room and (mod.room.waiting or not mod.room.active.is_empty()):
        if Time.get_ticks_msec() > deadline:
            return fail("Scroll acknowledgment timeout")
        await get_tree().process_frame
    await get_tree().process_frame

func check_host_scroll():
    var focus = AstraInput._is_game_window_focused
    AstraInput._is_game_window_focused = true
    var hud = mod.battle.machine.hud.action_panel.player_hud
    var button = hud.spell_buttons[0]
    var point = button.get_global_transform_with_canvas() * (button.size / 2)
    motion(point)
    await settle_scroll()
    if mod.state.get("slot") != 0:
        return fail("idle host Scroll preview")
    for down in [true, false]:
        var event = InputEventMouseButton.new()
        event.button_index = MOUSE_BUTTON_RIGHT
        event.position = point
        event.global_position = point
        event.pressed = down
        Input.parse_input_event(event)
        Input.flush_buffered_events()
        await get_tree().create_timer(0.2).timeout
    await settle_scroll()
    if mod.state.phase != "NOTHING" or mod.state.scrolls[0] == "":
        return fail("right-click cancellation")
    printerr("OBS host right click canceled preview")
    await key_event(KEY_A, true)
    await key_event(KEY_A, false)
    await settle_scroll()
    if mod.state.get("slot") != 0 or not mod.state.castable:
        return fail("host shortcut preview")
    var step = mod.room.sequence
    mod._action("cast", 1)
    if mod.room.sequence != step:
        return fail("wrong-slot cast accepted")
    await key_event(KEY_SPACE, true)
    await key_event(KEY_SPACE, false)
    await settle_scroll()
    AstraInput._is_game_window_focused = focus
    if mod.room.sequence != step+1 or mod.state.scrolls[0] != "":
        return fail("host Space cast")
    # Move off the HUD before ownership changes. Hovering an upgrade pauses
    # the host through the native header even when a guest owns the action.
    motion(Vector2(630, 230))
    await get_tree().create_timer(0.3).timeout
    printerr("OBS host Space confirmed active slot, wrong slot rejected")

func check_scroll_switching():
    var focus = AstraInput._is_game_window_focused
    AstraInput._is_game_window_focused = true
    var initial = mod.battle.record()
    var initial_id = mod.room.serial
    var spells = mod.battle.machine.hud.action_panel.player_hud
    var target = spells.spell_buttons[2]
    var point = target.get_global_transform_with_canvas() * (target.size / 2)
    motion(point)
    await settle_scroll()
    if mod.state.get("slot") != 2 or mod.panel.shown.has("cast") or mod.panel.shown.has("scroll2"):
        return fail("native preview or duplicate Scroll controls")
    motion(Vector2(630, 230))
    await settle_scroll()
    if mod.battle.record() != initial:
        return fail("pointer exit did not restore actor")
    for code in [KEY_A, KEY_W, KEY_S, KEY_D, KEY_X]:
        await key_event(code, true)
        await key_event(code, false)
        await settle_scroll()
        var expected = {KEY_A: 0, KEY_W: 1, KEY_S: 2, KEY_D: 2, KEY_X: -1}
        printerr("OBS native ", OS.get_keycode_string(code), " slot=", mod.state.get("slot", -1))
        if mod.state.get("slot", -1) != expected[code]:
            return fail("Scroll key selection")
    AstraInput._is_game_window_focused = focus
    if mod.battle.record() != initial:
        return fail("Scroll cancellation changed battle")
    if mod.room.serial != initial_id or mod.room.waiting:
        return fail("Scroll preview used a request receipt")
    click(point)
    click(point)

func write_flag(key, text):
    var file = FileAccess.open(out+key,FileAccess.WRITE)
    file.store_string(text)
    file.close()

func record_control_page_open(url: String) -> Error:
    control_page_urls.append(url)
    return OK

func await_dashboard_read(stage: String, code := "") -> bool:
    write_flag(stage, code)
    var deadline = Time.get_ticks_msec() + 12000
    while not FileAccess.file_exists(out + stage + "-checked"):
        if Time.get_ticks_msec() > deadline:
            fail("dashboard did not confirm " + stage)
            return false
        await get_tree().process_frame
    return true

func check_control_page_reopen() -> bool:
    var url = "http://127.0.0.1:39732"
    if control_page_urls != [url]:
        fail("default browser did not receive the control page address")
        return false
    var first_code = mod.room.code
    if not await await_dashboard_read("web-first", first_code):
        return false
    press("close")
    if mod.room or not await await_dashboard_read("web-closed"):
        fail("control page did not stay open after room closure")
        return false
    press("multi")
    await get_tree().create_timer(0.1).timeout
    press("host")
    await get_tree().create_timer(0.3).timeout
    if not mod.room or mod.room.code == first_code or control_page_urls != [url, url]:
        fail("reopening the room did not refresh the control page")
        return false
    return await await_dashboard_read("web-second", mod.room.code)

func host():
    Player.profile.metrics[GameData.METRIC_BIOME_WINS.id] = 1
    for t in GameData.get_all_tutorials():
        Player.profile.record_viewed_tutorial(t)
    if edge:
        for job in GameData.get_all_champion_jobs():
            if job.id in OTHER_JOBS:
                Player.profile.past_achievements[job.unlock_achievement.id] = true
    gsm._states[GameState.StateId.MAIN_MENU]._on_game_started()
    if campaign:
        var rng = Player.run_state.rng
        rng.global_seed = 12345
        for generator in [rng.world, rng.reward, rng.battle]:
            generator.seed = rng.global_seed
    else:
        Player.run_state.rng.restore(42, 23456789, 23456789, 23456789)
    await get_tree().create_timer(0.6).timeout
    if edge and not await check_picker_round_trip():
        return
    var positions = picker_positions()
    press("multi")
    await get_tree().create_timer(0.1).timeout
    press("host")
    await get_tree().create_timer(0.3).timeout
    if not mod.room or not mod.panel.controls.start.disabled:
        return fail("early start")
    if edge and not await check_control_page_reopen():
        return
    mod.room.suppress_previews = OS.get_environment("TRIO_NO_PREVIEW") == "1"
    write_flag("pin",mod.room.code)
    while mod.room.members.size() < 2:
        await get_tree().process_frame
    await get_tree().create_timer(1.1).timeout
    if outage:
        var cutoff = Time.get_ticks_msec() + 40000
        while not FileAccess.file_exists(out + "lobby-restored"):
            if Time.get_ticks_msec() > cutoff or mod.room.join_ids.size() != 2:
                return fail("lost 3P during lobby interruption")
            await get_tree().process_frame
    if idle_test:
        while not mod.room.lobby_ready():
            await get_tree().process_frame
        write_flag("idle-cut", "pause idle 3P traffic")
        await get_tree().create_timer(26.0).timeout
        if not mod.room or not mod.room.lobby_ready():
            return fail("idle room lost a seat")
        printerr("OBS idle 26 seconds, all seats retained")
    printerr("OBS joined ", mod.state.online, " ", mod.state.jobs)
    if edge:
        if picker_positions() != positions:
            return fail("lobby portrait grid moved")
        if not await check_lobby_portraits():
            return
    var ready_deadline = Time.get_ticks_msec() + 15000
    while mod.room and mod.panel.controls.start.disabled:
        if Time.get_ticks_msec() > ready_deadline:
            return fail("missing lobby ACK")
        await get_tree().process_frame
    press("start")
    await get_tree().create_timer(0.5).timeout
    if not mod.picker._is_selecting_leader:
        return fail("leader")
    if campaign or preview_probe:
        mod.picker.context.units.selected_unit = mod.picker.role_columns[1].selected_unit
    mod.picker.confirm_button.press()
    await get_tree().create_timer(1.3).timeout
    var d = gsm._states[gsm._current_state]._difficulty_select_scene
    if combo:
        for spell in GameData.get_all_spells():
            if spell.id == "SPELL_HEROIZE":
                Player.run_state.inventory.add_spell_from_data(spell)
                break
    d._exit_and_start_run()
    if preview_probe:
        await run_preview()
        return
    if campaign:
        await run_campaign()
        return
    var order = [2, 3] if edge else [2, 3, 1]
    for slot in order:
        var start = Time.get_ticks_msec()
        while not mod.state.get("available",[]).has(slot):
            await get_tree().create_timer(1.0).timeout
            if mod.state.phase == "ENEMIES_SPAWNING":
                var modal = mod.battle.machine._get_current_state()._run_start_modal
                if is_instance_valid(modal) and modal.confirm_button.visible:
                    modal.confirm_button.press()
            if Time.get_ticks_msec() - start > 20000:
                return fail("battle did not become ready")
        printerr("OBS ready to act ", slot," ",mod.state.phase," ",mod.state.units)
        await get_tree().create_timer(0.5).timeout
        while not mod.room.active.is_empty():
            await get_tree().process_frame
        if not failure.is_empty():
            if failure == "timeout":
                write_flag("cut", "partition third peer")
            else:
                write_flag("diverge", "change one local stat")
                await get_tree().create_timer(0.2).timeout
            # Dropping a preview or delegation no longer starts the command timer.
            mod._action("scroll", 0)
            await get_tree().process_frame
            var sent_at = Time.get_ticks_msec()
            mod._action("cast", 0)
            if mod.room.active.get("action") != "cast":
                return fail("missing test cast")
            while mod.room:
                await get_tree().process_frame
            if failure == "timeout":
                var elapsed = Time.get_ticks_msec() - sent_at
                printerr("OBS ACK timeout ms ", elapsed)
                if elapsed < 20000 or elapsed > 21500:
                    return fail("unexpected ACK timeout")
            var expected_reason = "timed out" if failure == "timeout" else "State mismatch"
            if gsm._current_state != GameState.StateId.MAIN_MENU or not expected_reason in mod.note:
                return fail("exit cause " + mod.note)
            printerr("CHECK PASS host ", mod.note)
            get_tree().quit()
            return
        if resume_test and slot == 2:
            write_flag("interrupted", "drop the 3P receipt")
        if edge and slot == 3:
            await check_host_scroll()
        if edge and slot == 2:
            await check_shortcuts()
            while not FileAccess.file_exists(out+"keys2") or not FileAccess.file_exists(out+"keys3"):
                await get_tree().process_frame
            write_flag("web", "ready")
            while not mod.battle.owner:
                await get_tree().process_frame
        else:
            press("role%d" % slot)
            await get_tree().process_frame
            await get_tree().process_frame
            press("delegate")
        await get_tree().create_timer(0.25).timeout
        var m = mod.battle.machine
        printerr("OBS owner ",mod.battle.owner," ",m._current_state)
        if mod.battle.owner != slot:
            return fail("owner")
        if edge and slot == 3:
            while mod.battle.owner == 3:
                await get_tree().process_frame
            if mod.battle.owner != 1:
                return fail("failed takeover")
            printerr("OBS takeover ", mod.state.online)
        var local_owner = mod.battle.owner == 1
        var previous_step = mod.room.sequence
        if local_owner:
            var resume_deadline = Time.get_ticks_msec() + 2500
            while mod.state.paused:
                if Time.get_ticks_msec() > resume_deadline:
                    var header = m.hud.header
                    printerr("OBS paused ", [AstraInput.is_input_paused(), header.map_blocking_background.visible,
                        header.blocking_background.visible, header.passive_blocking_background.visible, header.tutorial_blocking_background.visible,
                        m._get_current_state()._tutorial_view.is_showing if m._get_current_state()._tutorial_view else false, mod.room.active])
                    return fail("paused during takeover")
                await get_tree().process_frame
            var state = m._get_current_state()
            for t in [state._skill.actor_tile] + state._skill.available_tiles:
                var index = mod.battle.targets.find(t)
                mod._action("hover", index)
                await get_tree().process_frame
                while mod.room and not mod.room.active.is_empty():
                    await get_tree().process_frame
                if not mod.room:
                    return fail("lost room during preview: " + mod.note)
                if mod.state.valid:
                    mod._action("move", index)
                    break
        var action_deadline = Time.get_ticks_msec() + (55000 if resume_test else 18000)
        if local_owner:
            if not await finish_own_action(previous_step):
                return
        while mod.room and mod.battle.owner != 0:
            if Time.get_ticks_msec() > action_deadline:
                return fail("action timeout")
            await get_tree().process_frame
        if not mod.room or mod.room.sequence <= previous_step:
            return fail("no matching execution")
        printerr("OBS committed ",slot," ",m._current_state," ",mod.battle.last_action)
    await get_tree().create_timer(4.0).timeout
    if edge:
        if mod.state.scrolls[2] != "" or mod.state.online.size() != 2:
            return fail("scroll or seat")
        await check_shortcuts()
        if mod.state.available.has(3) or mod.state.scrolls[2] != "":
            return fail("spent move or Scroll restored")
    else:
        if not mod.state.available.is_empty():
            return fail("extra action")
        if not mod.battle.machine.hud.action_panel.next_turn_button.is_visible_in_tree():
            return fail("missing next turn button after handoff")
        mod.battle.machine.hud.action_panel.next_turn_button.press()
        await get_tree().create_timer(6.0).timeout
        if mod.state.turn < 2 or mod.state.available.is_empty():
            return fail("next turn")
    printerr("OBS final ",mod.state)
    while not mod.room.active.is_empty():
        await get_tree().process_frame
    await get_tree().create_timer(0.7).timeout
    printerr("OBS state ",JSON.stringify(mod.battle.record()))
    gsm.fire(GameState.EventId.QUIT_TO_MENU)
    await get_tree().create_timer(0.5).timeout
    if mod.room != null:
        return fail("room stayed open")
    printerr("CHECK PASS host")
    get_tree().quit()

func await_execution(previous_step):
    var deadline = Time.get_ticks_msec() + 25000
    while mod.room:
        await get_tree().process_frame
        if not mod.room or Time.get_ticks_msec() > deadline:
            break
        if mod.room.sequence > previous_step and mod.room.active.is_empty() and not mod.room.waiting and not mod.state.paused:
            if mod.battle.owner == role and mod.panel.shown.has("end_action"):
                return true
            fail("action handed back before End action")
            return false
    fail("execution did not settle")
    return false

func finish_own_action(previous_step):
    if not await await_execution(previous_step):
        return false
    if mod.battle.machine.hud.action_panel.next_turn_button.is_visible_in_tree():
        fail("next turn exposed before End action")
        return false
    if combo and role == 2:
        var slot = mod.state.scrolls.find("SPELL_HEROIZE")
        if slot < 0 or mod.state.phase != "NOTHING" or mod.state.can_target:
            fail("expected spent move and Heroize")
            return false
        var button = mod.battle.machine.hud.action_panel.player_hud.spell_buttons[slot]
        click(button.get_global_transform_with_canvas() * (button.size / 2))
        if not await await_execution(previous_step + 1):
            return false
        if mod.state.phase != "PLAYER_SKILL_TARGETING" or mod.state.scrolls[slot] != "":
            fail("Heroize did not restore targeting")
            return false
        var target = mod.battle.machine._get_current_state()._skill.available_tiles[0]
        var tile = mod.state.tiles[mod.battle.targets.find(target)]
        click(Vector2(tile[0],tile[1]))
        if not await await_execution(previous_step + 2):
            return false
        if mod.state.get("can_target", false):
            fail("second move should be spent")
            return false
        var rush = mod.state.scrolls.find("SPELL_RUSH")
        if rush < 0:
            fail("missing second Scroll")
            return false
        var second = mod.battle.machine.hud.action_panel.player_hud.spell_buttons[rush]
        click(second.get_global_transform_with_canvas() * (second.size / 2))
        if not await await_execution(previous_step + 3):
            return false
        if mod.state.scrolls[rush] != "" or mod.state.get("can_target", false):
            fail("second Scroll failed or granted an extra Move")
            return false
        printerr("OBS 2P Move -> Heroize -> Move -> Rush without redelegation")
    if combo and role == 1:
        var before = mod.room.sequence
        mod._action("next_turn")
        if mod.room.sequence != before or mod.battle.owner != role:
            fail("host advanced turn before handoff")
            return false
    if edge and role == 2 and mod.state.phase != "PLAYER_SKILL_TARGETING":
        fail("Scroll spent the actor's Move")
        return false
    printerr("OBS End action ", role, "P assigned=", mod.state.assigned)
    press("end_action")
    return true

func guest():
    while not FileAccess.file_exists(out+"pin") or (role == 3 and not FileAccess.file_exists(out+"joined")):
        await get_tree().create_timer(0.05).timeout
    if edge and role == 2:
        press("invite")
        await get_tree().create_timer(0.2).timeout
        # The rejected connection has a separate ENet socket. Reserve the
        # test relay's single return port for the session that joins.
        mod.panel.address.text = "127.0.0.1:" + OS.get_environment("TRIO_HOST_PORT")
        mod.panel.pin.text = "bad-code"
        press("connect")
        await get_tree().create_timer(0.8).timeout
        if mod.room or get_tree().paused:
            return fail("bad pin")
        printerr("OBS rejected ", mod.note)
    press("invite")
    await get_tree().create_timer(0.1).timeout
    mod.panel.address.text = OS.get_environment("TRIO_ENDPOINT") if not OS.get_environment("TRIO_ENDPOINT").is_empty() else address
    mod.panel.pin.text = FileAccess.get_file_as_string(out+"pin")
    press("connect")
    await get_tree().create_timer(0.2).timeout
    while mod.room and mod.room.seat == 0:
        await get_tree().process_frame
    if not mod.room or mod.room.seat != role:
        return fail("seat " + mod.note)
    mod.room.suppress_previews = OS.get_environment("TRIO_NO_PREVIEW") == "1"
    if role == 2:
        write_flag("joined","ok")
    while not mod.state.has("jobs"):
        await get_tree().process_frame
    await get_tree().create_timer(0.2).timeout
    if edge:
        if not await check_lobby_portraits():
            return
        while mod.room and mod.state.get("phase") == "lobby":
            await get_tree().process_frame
        if not mod.room or not mod.lobby_portraits.is_empty():
            return fail("guest portraits remained selectable after lobby")
    else:
        if outage and role == 3:
            write_flag("lobby-cut", "pause 3P traffic")
        press("next")
        if outage and role == 3:
            # Force a receipt-bearing request so we can observe restoration.
            mod._action("restart")
            while mod.room and mod.room.waiting:
                await get_tree().process_frame
            if not mod.room or mod.room.seat != 3:
                return fail("guest lost its seat: " + mod.note)
            write_flag("lobby-restored", "accepted")
        await get_tree().create_timer(0.3).timeout
    printerr("OBS guest ",role," ",mod.state.get("jobs", []))
    if preview_probe:
        await run_preview()
        return
    if not failure.is_empty():
        var changed := false
        while mod.room:
            if role == 3 and not changed and FileAccess.file_exists(out + "diverge"):
                mod.battle.machine.context.units.get_champions()[0].current_health -= 1
                changed = true
            await get_tree().process_frame
        if get_tree().paused or gsm._current_state != GameState.StateId.MAIN_MENU:
            return fail("guest still in room")
        printerr("CHECK PASS guest ", mod.note)
        get_tree().quit()
        return
    if campaign:
        await run_campaign()
        return
    if edge:
        while not mod.state.get("available", []).size() or not mod.room.active.is_empty():
            await get_tree().process_frame
        await check_shortcuts()
        write_flag("keys%d" % role, "ok")
    var final_state = {}
    var acted := false
    var denied := false
    while mod.room:
        await get_tree().process_frame
        if not mod.room:
            break
        if mod.battle.settled() and mod.room.active.is_empty():
            final_state = mod.battle.record()
        if not denied and mod.state.has("tiles") and mod.state.owner != role:
            var buttons = mod.battle.machine.hud.action_panel.player_hud.spell_buttons
            click(buttons[0].get_global_transform_with_canvas() * (buttons[0].size / 2))
            mod._action("cancel")
            denied = true
            if edge and role == 2:
                # Batch the seat change and takeover action into one poll.
                mod.set_process(false)
                await get_tree().create_timer(1.2).timeout
                mod.set_process(true)
        if mod.state.get("owner") != role or acted or mod.state.paused:
            continue
        printerr("OBS my turn ",role," ", mod.state.units)
        var previous_step = mod.room.sequence
        await get_tree().create_timer(0.65).timeout
        if combo and role == 2:
            press("undo")
            await settle_scroll()
            if mod.battle.owner != role or not mod.state.get("can_target", false):
                return fail("cancel lost control")
            press("target")
            await settle_scroll()
            if mod.state.phase != "PLAYER_SKILL_TARGETING":
                return fail("failed to select again")
        if edge:
            if role == 3:
                press("leave")
                acted = true
                break
            await check_scroll_switching()
            acted = await finish_own_action(previous_step)
            continue
        var tiles = mod.state.tiles
        var initial_id = mod.room.serial
        if role == 2 and mod.room.suppress_previews:
            # Press and release in one frame, before a hover simulation can settle.
            var target = mod.battle.machine._get_current_state()._skill.available_tiles[0]
            var index = mod.battle.targets.find(target)
            var point = Vector2(tiles[index][0], tiles[index][1])
            click(point)
            click(point)
            for frame in 6:
                await get_tree().process_frame
            if mod.room.serial != initial_id + 1:
                return fail("quick click must submit exactly one move")
            printerr("OBS 2P one Move from a quick double click without previews")
            acted = await finish_own_action(previous_step)
            continue
        var order = range(tiles.size())
        for index in order:
            if mod.state.get("owner") != role:
                return fail("lost turn")
            motion(Vector2(tiles[index][0],tiles[index][1]))
            await get_tree().create_timer(0.1).timeout
            while mod.room.waiting or not mod.room.active.is_empty():
                await get_tree().process_frame
            if mod.state.valid and mod.state.hover == index:
                printerr("OBS target ", index, " ",tiles[index]," ",mod.state.hover)
                var deadline = Time.get_ticks_msec() + 4000
                while not mod.panel._can_move(mod.state):
                    if Time.get_ticks_msec() > deadline:
                        return fail("missing matching preview")
                    await get_tree().process_frame
                await get_tree().create_timer(0.1).timeout
                if mod.panel.shown.has("commit") or mod.room.serial != initial_id:
                    return fail("move requires a button or preview receipt")
                printerr("OBS local preview without request ",role,"P")
                click(Vector2(tiles[index][0],tiles[index][1]))
                if role == 2:
                    click(Vector2(tiles[index][0],tiles[index][1]))
                acted = await finish_own_action(previous_step)
                break
        if not acted:
            return fail("no target")
    while mod.closing_room:
        await get_tree().process_frame
    printerr("OBS state ", JSON.stringify(final_state))
    printerr("OBS final ",mod.note," acted ",acted," denied ",denied)
    if not (edge and role == 3) and mod.note != "Room closed":
        return fail("guest disconnected: " + mod.note)
    if not acted or get_tree().paused or (not edge and not denied):
        return fail("guest ended")
    printerr("CHECK PASS guest")
    get_tree().quit()

func run_preview():
    var probe = load(preview_probe).new()
    add_child(probe)
    await probe.run(self)

func run_campaign():
    var driver = load(campaign).new()
    add_child(driver)
    await driver.run(mod, gsm, role)
