extends Node

# Exercise the same room commands as a player. Only the seat that owns the
# champion evaluates moves, in the game's separate preview simulation.
var mod
var gsm
var role
var offered := {}
var last_progress := 0
var last_status := ""
var final := {}
var last_camp := ""

func run(trio, game, seat):
    mod = trio
    gsm = game
    role = seat
    Engine.time_scale = 8.0
    PlayerPreferences.is_fast_battle_mode_enabled = true
    while mod.room:
        await get_tree().process_frame
        if not mod.room:
            break
        var status = str([mod.room.sequence, mod.state.get("phase"), gsm._current_state])
        if not mod.campaign.is_empty() and last_camp != JSON.stringify(mod.campaign):
            last_camp = JSON.stringify(mod.campaign)
            final = mod.campaign.progress
            printerr("CAMP ",last_camp)
        if role != 1 and mod.campaign.get("stage") == "finish" and mod.state.get("phase") != "finish":
            return fail("guest result replaced before host exit")
        if status != last_status:
            last_status = status
            last_progress = Time.get_ticks_msec()
            printerr("RUN ", status)
        if Time.get_ticks_msec() - last_progress > 35000:
            return fail("stalled " + status)
        if mod.room.waiting or not mod.room.active.is_empty():
            if role == 1 and mod.state.get("phase") == "ENEMIES_SPAWNING":
                var modal = mod.battle.machine._get_current_state()._run_start_modal
                if is_instance_valid(modal) and modal.confirm_button.visible:
                    modal.confirm_button.press()
            continue
        if gsm._current_state == GameState.StateId.END_MENU and role == 1 and mod.campaign.get("stage") == "finish":
            var end = gsm._states[gsm._current_state]
            printerr("RESULT completed=", end._run_state.is_completed, " lost=", end._run_state.is_lost, " nodes=", end._run_state.completed_node_count)
            if not end._run_state.is_completed and not end._run_state.is_lost:
                return fail("unfinished run")
            await get_tree().create_timer(2.0).timeout
            end._on_exited_to_main_menu()
            continue
        if not is_instance_valid(mod.battle.machine):
            continue
        var m = mod.battle.machine
        if mod.state.phase.begins_with("VIEWING"):
            if role == 1:
                await camp(m._get_current_state())
            continue
        if mod.state.paused:
            continue
        if mod.state.phase == "NOTHING" and mod.state.owner == role:
            get_parent().press("end_action")
        elif mod.state.phase == "NOTHING" and role == 1 and mod.state.owner == 0:
            if mod.state.available.is_empty():
                mod._action("next_turn")
                continue
            if mod.state.available.size() == 3 or mod.state.turn == 1:
                printerr("BOARD ",mod.state.turn," ",mod.state.rng[3]," ",mod.state.units)
            var slot = mod.state.available.back()
            mod._action("pick", slot)
            mod._action("delegate", slot)
        elif mod.state.owner == role:
            await act(m)
    printerr("END ",mod.note)
    if not (final.get("won", false) or final.get("lost", false)) or (role == 1 and not mod.note.is_empty()) or (role != 1 and mod.note != "Room closed"):
        return fail("unexpected shutdown")
    printerr("OBS state ", JSON.stringify(final))
    printerr("CHECK PASS campaign ",role)
    get_tree().quit()

func fail(message):
    printerr("CHECK FAIL ", message)
    get_tree().quit(1)

func score(units):
    var value = 0
    for unit in units.get_all_units():
        if not unit.is_alive:
            continue
        # Rebirth restores a full health bar. Ignoring it makes the driver
        # avoid landing the hit that spends the enemy's extra life.
        var health = unit.current_health
        if unit.modifiers.has_value(GameData.REBIRTH_MODIFIER):
            health += unit.max_health + 2
        if unit.modifiers.has_value(GameData.PROTECT_MODIFIER):
            health += 3
        if unit.team == Game.Team.PLAYER:
            value += 40 + 4 * health
        elif unit.is_minion:
            value -= 11 + 2 * health
        else:
            value -= 120 + 18 * health
    return value

func scroll_center(m, slot):
    var button = m.hud.action_panel.player_hud.spell_buttons[slot]
    return button.get_global_transform_with_canvas() * (button.size / 2)

func act(m):
    var state = m._get_current_state()
    if mod.state.phase == "SPELL_PREVIEWING":
        var slot = mod.state.slot
        if mod.state.castable:
            printerr("NATIVE click ", role, "P ", slot, " ", mod.state.spell)
            get_parent().click(scroll_center(m, slot))
        else:
            get_parent().motion(Vector2(630, 230))
        await get_tree().process_frame
        return
    if mod.state.phase != "PLAYER_SKILL_TARGETING":
        return
    var spells = Player.run_state.inventory.spells
    var sim = state.simulator
    for index in spells.size():
        if not spells[index]:
            continue
        var key = [m.get_instance_id(), mod.state.turn, index, role]
        if offered.has(key):
            continue
        sim.reset()
        var spell = sim.inventory.spells[index].spell_instance
        spell.reset_targeting_state()
        if spell.can_be_casted():
            offered[key] = true
            printerr("NATIVE hover ", role, "P ", index, " ", spells[index].spell_data.id)
            get_parent().motion(scroll_center(m, index))
            await get_tree().process_frame
            return
    if mod.state.valid:
        mod._action("move", mod.state.hover)
        return
    # Combat Study draws through Player.get_spell_at_level even when passed
    # the simulator inventory. Keep speculative draws out of the live run.
    var reward = Player.run_state.rng.reward
    var reward_state = reward.state
    var best = -INF
    var target = -1
    var skills = state._skill.actor.get_all_skills()
    var chosen = state._skill
    for skill in skills:
        if not skill.can_be_used() or (skill != state._skill and state._skill != skills[0]):
            continue
        if skill != state._skill:
            skill.reset_targeting_state()
        for tile in skill.available_tiles:
            reward.state = reward_state
            sim.reset()
            var event = await sim.simulate_skill_usage(skill, tile)
            if event == null:
                continue
            var value = score(sim.context.units)
            if sim.context.battle.is_running():
                await sim.simulate_turn_end()
                value += score(sim.context.units) * 0.35
            if not sim.context.battle.is_running():
                value += 5000 if sim.context.battle.is_victory() else -5000
            if value > best:
                best = value
                target = mod.battle.targets.find(tile)
                chosen = skill
    if reward.state != reward_state:
        printerr("OBS restored preview reward state ", state._skill.actor.job.id)
    reward.state = reward_state
    if chosen != state._skill:
        printerr("USE ", chosen.data.id)
        mod._action("skill", skills.find(chosen))
        return
    if target == -1:
        return fail("no legal target")
    printerr("MOVE ",role," ",target," ",best)
    mod._action("hover", target)

func camp(state):
    await get_tree().create_timer(1.0).timeout
    if not is_instance_valid(state) or not state._state_is_active:
        return
    if state is BattleState_ViewingConclusion:
        if is_instance_valid(state._biome_victory_screen):
            state._biome_victory_screen.exited.emit()
        return
    if not state is BattleState_ViewingVictory:
        return
    if is_instance_valid(state._score_card) and state._score_card.visible:
        if state._score_card.exited.is_connected(state._transition_into_camp):
            printerr("VICTORY ",Player.run_state.completed_node_count)
            state._score_card.exit_button.press()
    elif is_instance_valid(state._content_unlock_overlay) and state._content_unlock_overlay.visible:
        state._content_unlock_overlay._advance_to_next_content()
    elif is_instance_valid(state._level_up_screen):
        var screen = state._level_up_screen
        if not offered.has(screen.get_instance_id()):
            offered[screen.get_instance_id()] = true
            var pick = 0
            var priority = ["ACROBATICS", "STORM_CALL", "SHOCKWAVE", "NIMBUS", "USURPER", "CALISTHENICS"]
            for id in priority:
                var index = state._upgrade_options.map(func(u): return u.passive_data.id).find(id)
                if index >= 0:
                    pick = index
                    break
            printerr("UPGRADE ",state._upgrade_options[pick].passive_data.id)
            screen.upgrade_buttons[pick].press()
            screen.confirm_button.press()
    elif is_instance_valid(state._summon_reward_screen):
        var screen = state._summon_reward_screen
        if screen.visible and not offered.has(screen.get_instance_id()):
            offered[screen.get_instance_id()] = true
            printerr("SUMMON ",state._summon_options[0].id)
            screen.reward_buttons[0].press()
            screen.confirm_button.press()
    elif is_instance_valid(state._reward_screen):
        var screen = state._reward_screen
        if not offered.has(screen.get_instance_id()):
            offered[screen.get_instance_id()] = true
            var free = screen.inventory.get_spell_empty_slot_indices().size()
            var left = screen.reward_options_left.size() > screen.reward_options_right.size() and screen.reward_options_left.size() <= free
            var options = screen.reward_options_left if left else screen.reward_options_right
            if free >= options.size() and not options.is_empty():
                printerr("REWARD ",options.map(func(spell): return spell.spell_data.id))
                var buttons = screen.reward_buttons_left if left else screen.reward_buttons_right
                screen._select_reward_button(buttons[0])
                screen._on_confirmed()
            else:
                screen.skip_button.press()
    elif is_instance_valid(state._camp_screen) and state._camp_screen.visible:
        var screen = state._camp_screen
        # CampScreen rebuilds its enabled list one frame after becoming visible.
        if screen._enabled_buttons.is_empty() or Engine.get_process_frames() <= screen._open_frame + 1:
            return
        if state._level_ups < 0:
            return fail("negative level count")
        for button in [screen.level_up_button, screen.summon_reward_button, screen.scroll_reward_button, screen.leave_button]:
            if button in screen._enabled_buttons and button.visible and button.is_enabled:
                printerr("PRESS ",button.name)
                button.press()
                await get_tree().create_timer(0.7).timeout
                break
