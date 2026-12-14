extends Node

# All three copies run on the same computer. Use its shared clock, not
# process-relative ticks. Keep the instrumentation outside the shipped mod.
var mod
var driver
var role: int
var frame_serial := 0
var expected := {}

func stamp(event: String, serial: int, kind: String):
    printerr("PREVIEW ", event, " ", serial, " ", kind, " ", int(Time.get_unix_time_from_system() * 1000000))

func received(sender: int, data: Dictionary):
    if sender != 2:
        return
    stamp("receive", data.serial, data.kind)
    # This observer runs after the mod's preview handler.
    if mod.room.received_preview == data.serial:
        stamp("apply", data.serial, data.kind)
        frame_serial = int(data.serial)
        expected = data

func matches_preview() -> bool:
    var machine = mod.battle.machine
    if not is_instance_valid(machine):
        return false
    if expected.kind == "scroll":
        return mod.battle.scroll_input.selected() == int(expected.value)
    if machine._current_state != BattleState.StateId.PLAYER_SKILL_TARGETING:
        return false
    var skill = machine._get_current_state()._skill
    match expected.kind:
        "unscroll":
            return true
        "skill":
            return skill.actor.get_all_skills().find(skill) == int(expected.skill)
        "hover":
            return skill.selected_tile == mod.battle.targets[int(expected.value)]
    return false

func _process(_delta):
    # macOS can completely suspend presentation for occluded game windows.
    # Submit one render without swapping buffers for each pending measurement.
    if frame_serial and mod.room and mod.room.sequence == 1 and matches_preview():
        RenderingServer.force_draw(false)

func drawn():
    if frame_serial and mod.room and mod.room.sequence == 1 and matches_preview():
        stamp("draw", frame_serial, expected.kind)
        frame_serial = 0

func sample(kind, value):
    var serial = mod.room.preview_id + 1
    expected = {"kind": kind, "value": value, "skill": value}
    frame_serial = serial
    stamp("input", serial, kind)
    match kind:
        "hover":
            var tile = mod.state.tiles[value]
            driver.motion(Vector2(tile[0], tile[1]))
        "skill":
            driver.press("skill%d" % value)
        "scroll":
            var button = mod.battle.machine.hud.action_panel.player_hud.spell_buttons[value]
            driver.motion(button.get_global_transform_with_canvas() * (button.size / 2))
        "unscroll":
            driver.motion(Vector2(630, 230))
    var deadline = Time.get_ticks_msec() + 1500
    while mod.room and (frame_serial or mod.room.preview_id < serial):
        if Time.get_ticks_msec() > deadline:
            driver.fail("preview not rendered or sent: " + str([serial, kind, value, mod.state.phase, mod.room.preview_id]))
            return false
        await get_tree().process_frame
    if not mod.room or mod.room.sequence != 1 or mod.room.waiting or mod.room.preview_id != serial:
        driver.fail("unexpected receipt or serial during preview")
        return false
    stamp("sent", serial, kind)
    await get_tree().create_timer(0.12).timeout
    return true

func exercise():
    var initial = mod.room.serial
    var tiles = mod.battle.machine._get_current_state()._skill.available_tiles
    var a = mod.battle.targets.find(tiles.front())
    var b = mod.battle.targets.find(tiles.back())
    if a == b or mod.state.skills < 2:
        return driver.fail("preview fixture needs two targets and two skills")
    for i in 20:
        if not await sample("hover", a if i % 2 == 0 else b):
            return
    for i in 10:
        if not await sample("skill", 1 - i % 2):
            return
    for i in 10:
        if not await sample("scroll", 2) or not await sample("unscroll", 2):
            return
    if mod.room.serial != initial:
        return driver.fail("preview produced a reliable request")
    # Leave time for the final preview to reach both observers before casting.
    await get_tree().create_timer(2.0).timeout
    var button = mod.battle.machine.hud.action_panel.player_hud.spell_buttons[2]
    driver.click(button.get_global_transform_with_canvas() * (button.size / 2))

func run(parent):
    process_priority = 100
    driver = parent
    mod = driver.mod
    role = driver.role
    mod.room.preview.connect(received)
    RenderingServer.frame_post_draw.connect(drawn)
    var deadline = Time.get_ticks_msec() + 75000
    var acted := false
    while mod.room:
        await get_tree().process_frame
        if not mod.room or Time.get_ticks_msec() > deadline:
            return driver.fail("preview test timed out or disconnected")
        if role == 1 and mod.state.get("phase") == "ENEMIES_SPAWNING":
            var modal = mod.battle.machine._get_current_state()._run_start_modal
            if is_instance_valid(modal) and modal.confirm_button.visible and modal.confirm_button.is_enabled:
                modal.confirm_button.press()
        if role == 1 and not acted and mod.state.get("available", []).has(2) and mod.room.active.is_empty():
            acted = true
            driver.press("role2")
            for i in 3:
                await get_tree().process_frame
            driver.press("delegate")
        if role == 2 and not acted and mod.state.get("owner") == 2 and not mod.state.paused:
            acted = true
            await get_tree().create_timer(0.5).timeout
            await exercise()
        if mod.room and mod.room.sequence == 2 and mod.room.active.is_empty() and mod.battle.settled():
            var result = mod.battle.record()
            if result.last != "P2 / SPELL_RUSH" or result.scrolls[2] != "":
                return driver.fail("wrong final cast")
            printerr("OBS state ", JSON.stringify(result))
            driver.write_flag("complete-" + str(role), "ok")
            break
    if role == 1:
        while not FileAccess.file_exists(driver.out + "complete-2") or not FileAccess.file_exists(driver.out + "complete-3"):
            if Time.get_ticks_msec() > deadline:
                return driver.fail("missing final state")
            await get_tree().process_frame
        driver.gsm.fire(GameState.EventId.QUIT_TO_MENU)
    while mod.room or mod.closing_room:
        if Time.get_ticks_msec() > deadline:
            return driver.fail("room did not close")
        await get_tree().process_frame
    printerr("CHECK PASS preview ", role)
    get_tree().quit()
