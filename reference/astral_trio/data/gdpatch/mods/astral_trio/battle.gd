extends RefCounted

# Both the host client and guests drive the native state machine through this
# adapter. Local cursor polling must never advance a preview independently.
signal host_action(kind: String)
const State = BattleState.StateId
const Scrolls = preload("res://gdpatch/mods/astral_trio/scrolls.gd")
var scroll_input := Scrolls.new()
var returning_actor: UnitChampion
var machine: BattleStateMachine
# The player in control can differ from the champion after a takeover.
var owner := 0
var assigned := 0
var resume_targeting := false
var candidate := 0
var hovered := -1
var last_action := ""
var targets := []
var guest := false
var outcome := {}
var protected := false
var restart_allowed := false
var scene_input_enabled := false

func attach(next: BattleStateMachine, is_guest: bool):
    detach()
    guest = is_guest
    outcome = {}
    returning_actor = null
    machine = next
    machine.entering.connect(_entered)
    machine.tree_exiting.connect(detach)
    var idle = machine._states[State.NOTHING]
    idle.fire.disconnect(machine.fire)
    idle.fire.connect(_idle_event)
    var scene = machine.get_parent()
    restart_allowed = machine.context.battle.can_restart_turn
    machine.context.battle.can_restart_turn = false
    machine.hud.header.reset_turn_button.pressed.disconnect(scene._on_reset_turn_button_pressed)
    # The developer menu and Ctrl/Cmd+Z can also rebuild the local battle.
    scene_input_enabled = scene.is_processing_unhandled_input()
    scene.set_process_unhandled_input(false)
    scene.debug_menu.restart_requested.disconnect(scene._on_battle_restart_requested)
    targets = machine.map.get_all_tiles().duplicate()
    targets.sort_custom(func(a, b):
        if a.coordinates.y != b.coordinates.y:
            return a.coordinates.y < b.coordinates.y
        return a.coordinates.x < b.coordinates.x)
    _entered(machine._current_state)

func detach():
    if is_instance_valid(machine):
        _protect(false)
        machine.entering.disconnect(_entered)
        machine.tree_exiting.disconnect(detach)
        var idle = machine._states[State.NOTHING]
        if is_instance_valid(idle):
            idle.fire.disconnect(_idle_event)
            idle.fire.connect(machine.fire)
        var scene = machine.get_parent()
        if scene and scene.state_machine == machine and not scene.is_queued_for_deletion():
            machine.context.battle.can_restart_turn = restart_allowed
            machine.hud.header.reset_turn_button.pressed.connect(scene._on_reset_turn_button_pressed)
            scene.set_process_unhandled_input(scene_input_enabled)
            scene.debug_menu.restart_requested.connect(scene._on_battle_restart_requested)
    machine = null
    _release_control()
    candidate = 0
    hovered = -1
    last_action = ""
    targets.clear()

func _idle_event(event):
    if event == BattleState.EventId.TURN_ACTIONS_DEPLETED:
        if not guest and not owner:
            host_action.emit("next_turn")
    else:
        machine.fire(event)

func _entered(state):
    hovered = -1
    candidate = 0
    if state in [State.TURN_ENDING, State.TURN_STARTING, State.VIEWING_VICTORY, State.VIEWING_DEFEAT, State.VIEWING_CONCLUSION]:
        _release_control()
    _protect(state not in [State.VIEWING_VICTORY, State.VIEWING_DEFEAT, State.VIEWING_CONCLUSION])
    # Both sides have completed combat here. The host's next enter() resets
    # skill flags and awards experience, while guests wait for camp data.
    if state in [State.VIEWING_VICTORY, State.VIEWING_DEFEAT]:
        outcome = record()

func _protect(enabled: bool):
    if protected == enabled:
        return
    protected = enabled
    if is_instance_valid(machine.get_parent()):
        machine.get_parent().set_physics_process(not enabled)
    if is_instance_valid(machine.map):
        machine.map.set_process_unhandled_input(not enabled)
    var panel = machine.hud.action_panel
    if enabled:
        scroll_input.attach(machine)
    else:
        scroll_input.detach()
    panel.unit_hud.set_block_signals(enabled)

func _release_control():
    owner = 0
    assigned = 0
    resume_targeting = false
    returning_actor = null

func controller() -> int:
    return owner if owner else 1

func available() -> Dictionary:
    if owner:
        return {}
    return _movable()

func _movable() -> Dictionary:
    var choices := {}
    if machine._current_state == State.NOTHING and machine.context.battle.is_running():
        for unit in machine.context.units.get_champions():
            if unit.is_alive and unit.has_usable_skill():
                choices[GameData.CHAMPION_ROLES.find(unit.job.role) + 1] = unit
    return choices

func blocked() -> bool:
    var state = machine._get_current_state()
    return (not guest and AstraInput.is_input_paused()) or machine.get_tree().paused or (state._tutorial_view != null and state._tutorial_view.is_showing)

func tick():
    # The HUD shows the reset container again at the start of each turn.
    var header = machine.hud.header
    header.battle_element_background.hide()
    if header.reset_turn_button.is_enabled:
        header.reset_turn_button.is_enabled = false
    if machine._current_state == State.ENEMIES_SPAWNING:
        if guest:
            var modal = machine._get_current_state()._run_start_modal
            if is_instance_valid(modal) and modal.confirm_button.visible and modal.confirm_button.is_enabled:
                modal.confirm_button.press()
        return
    if machine._current_state == State.NOTHING:
        var panel = machine.hud.action_panel
        if owner and resume_targeting and settled():
            resume_targeting = false
            if _select_assigned():
                return
        if (owner or guest) and panel.next_turn_button.visible:
            panel.toggle_next_turn_button(false, false, true)
        panel.should_show_champion_cycle_prompts = false
        var choices := available()
        if not choices.has(candidate):
            candidate = 0 if choices.is_empty() else choices.keys()[0]

func settled() -> bool:
    if not is_instance_valid(machine):
        return false
    match machine._current_state:
        State.PLAYER_SKILL_TARGETING, State.SPELL_PREVIEWING:
            return not machine._get_current_state()._is_waiting_on_simulation
        State.NOTHING:
            return machine.context.battle.is_running() and machine.context.battle.turn_number > 0
        State.VIEWING_VICTORY, State.VIEWING_DEFEAT, State.VIEWING_CONCLUSION:
            return true
    return false

func intent(kind: String, value: int) -> Dictionary:
    if not is_instance_valid(machine) or not protected:
        return {}
    if kind in ["scroll", "cast"]:
        if scroll_input.selected() != value or value < 0:
            return {}
        return {"kind": "scroll", "value": value, "spell": machine.engine.selected_spell.spell_data.id}
    if kind == "unscroll":
        return {"kind": kind, "value": value}
    if machine._current_state != State.PLAYER_SKILL_TARGETING:
        return {}
    var state = machine._get_current_state()
    if kind == "move" and (hovered != value or not valid_target(state)):
        return {}
    var skill = state._skill
    var path := []
    for tile in skill.get_copy_of_previous_path():
        path.append(targets.find(tile))
    return {"kind": kind, "actor": skill.actor.job.id, "skill": skill.actor.get_all_skills().find(skill),
        "skill_id": skill.data.id, "value": hovered, "path": path}

func preview(kind: String, seat: int, value: int) -> bool:
    # Some native simulations draw rewards through Player.run_state.
    if not settled() or not protected:
        return false
    var saved = random_state()
    var applied = _preview(kind, seat, value)
    if random_state() != saved:
        restore_random(saved)
    return applied

func _preview(kind: String, seat: int, value: int) -> bool:
    if seat != controller():
        return false
    if kind in ["scroll", "unscroll"]:
        scroll_input.replaying = true
        var result = _scroll(kind, seat, value)
        scroll_input.replaying = false
        return result
    if machine._current_state != State.PLAYER_SKILL_TARGETING:
        return false
    var state = machine._get_current_state()
    if kind == "skill":
        var skills = state._skill.actor.get_all_skills()
        if value < 0 or value >= skills.size() or not skills[value].can_be_used():
            return false
        if state._skill != skills[value]:
            machine.hud.action_panel.unit_hud.select_skill_at_index(value, true)
            state._on_skill_selected(skills[value])
            hovered = targets.find(state._skill.selected_tile)
        return true
    if kind != "hover" or value < 0 or value >= targets.size() or state._previous_update_frame == Engine.get_process_frames():
        return false
    machine.map.set_hovered_tile(targets[value])
    hovered = value
    return true

func _index(value, size: int) -> bool:
    return (value is int or value is float) and value >= 0 and value < size and int(value) == value

func _clear_spell(seat: int) -> bool:
    var current = scroll_input.selected()
    return current < 0 or preview("unscroll", seat, current)

func _select_spell(seat: int, value: int, args: Dictionary) -> bool:
    var spells = machine.context.battle.inventory.spells
    if not _index(value, spells.size()) or not spells[value] or spells[value].spell_data.id != args.get("spell"):
        return false
    return scroll_input.selected() == value or preview("scroll", seat, value)

func _target(seat: int, args: Dictionary) -> bool:
    if not _clear_spell(seat) or machine._current_state != State.PLAYER_SKILL_TARGETING:
        return false
    var state = machine._get_current_state()
    var skills = state._skill.actor.get_all_skills()
    var index = args.get("skill")
    if not _index(index, skills.size()) or args.get("actor") != state._skill.actor.job.id:
        return false
    var skill = skills[int(index)]
    if args.get("skill_id") != skill.data.id or not skill.can_be_used():
        return false
    var value = args.get("value")
    if value == -1:
        return preview("skill", seat, int(index))
    if not _index(value, targets.size()) or not args.get("path") is Array or args.path.size() > targets.size():
        return false
    var tile = targets[int(value)]
    var path: Array[MapTile] = []
    var previous = state._actor_starting_tile
    for step in args.path:
        if not _index(step, targets.size()):
            return false
        var next = targets[int(step)]
        if next in path or machine.context.map_controller.distance_between_tiles(previous, next) != 1:
            return false
        if next.move_condition == MapTile.MoveCondition.BLOCKED and not skill.can_path_through_obstacles:
            return false
        path.append(next)
        previous = next
    if not path.is_empty() and (path[-1] != tile or path.size() > skill.actor.move_range_clamped):
        return false
    if state._skill == skill and hovered == value and skill.get_copy_of_previous_path() == path:
        return true
    if not preview("skill", seat, int(index)):
        return false
    # Rebuild the exact route even when ENet dropped every intermediate hover.
    var saved = random_state()
    skill.set_previous_path(path)
    state._previous_hovered_tile = null
    state._previous_update_frame = -1
    state._update_targeting_state(tile)
    hovered = int(value)
    if random_state() != saved:
        restore_random(saved)
    return skill.selected_tile == tile and skill.get_copy_of_previous_path() == path

func show_preview(seat: int, args: Dictionary) -> bool:
    if not protected or not settled() or seat != controller():
        return false
    match args.get("kind"):
        "scroll":
            return _index(args.get("value"), 4) and _select_spell(seat, int(args.value), args)
        "unscroll":
            return _clear_spell(seat)
        "hover", "skill":
            return _target(seat, args)
    return false

func _select_assigned() -> bool:
    var unit = _movable().get(assigned)
    if not unit:
        return false
    var tile = machine.context.map_controller.get_unit_tile(unit)
    if not tile or tile.unit != unit:
        return false
    machine.map.set_hovered_tile(tile)
    machine._on_map_tile_pressed(tile)
    return machine._current_state == State.PLAYER_SKILL_TARGETING

func _clear_selection() -> bool:
    if not _clear_spell(controller()):
        return false
    if machine._current_state == State.PLAYER_SKILL_TARGETING:
        machine._get_current_state()._cancel_targeting(BattleState.EventId.PLAYER_SKILL_CANCELED)
    return machine._current_state == State.NOTHING

func _finish_action():
    _release_control()
    if not guest and available().is_empty():
        machine.hud.action_panel.toggle_next_turn_button(true, false, true)

func set_control(op: Dictionary) -> bool:
    # Reconnects can skip earlier control notices. Restore absolute ownership.
    if not is_instance_valid(machine) or not protected or not _clear_selection():
        return false
    if op.action == "end_action":
        _finish_action()
        return true
    owner = int(op.owner)
    assigned = int(op.assigned)
    return op.action == "cancel" or _select_assigned()

func apply(action: String, seat: int, value: int, online: Array, args: Dictionary) -> bool:
    if not settled() or not protected:
        return false
    if seat != controller():
        return false
    if action == "end_action" or action == "cancel":
        if not owner or not _clear_selection():
            return false
        if action == "end_action":
            _finish_action()
        return true
    if action == "cast":
        if args.get("value") != value or not _select_spell(seat, value, args):
            return false
        scroll_input.replaying = true
        var applied := _scroll(action, seat, value)
        scroll_input.replaying = false
        return applied
    if not _clear_spell(seat):
        return false
    if machine._current_state == State.NOTHING:
        if owner:
            return action == "target" and _select_assigned()
        var choices := available()
        if action == "next_turn" and choices.is_empty():
            machine.fire(BattleState.EventId.TURN_ACTIONS_DEPLETED)
            return true
        if action != "delegate" or not choices.has(value):
            return false
        assigned = value
        owner = value if online.has(value) else 1
        if _select_assigned():
            return true
        _release_control()
        return false
    var state = machine._get_current_state()
    if machine._current_state != State.PLAYER_SKILL_TARGETING:
        return false
    if action != "move" or value < 0 or value != args.get("value") or not _target(seat, args):
        return false
    if value != hovered or not valid_target(state):
        return false
    var tile = targets[value]
    last_action = "P%d / %s / %s" % [seat, state._skill.data.id, tile.coordinates]
    resume_targeting = true
    machine._on_map_tile_pressed(tile)
    return true

func _scroll(action: String, seat: int, index: int) -> bool:
    var spells = machine.context.battle.inventory.spells
    if index < 0 or index >= spells.size() or not spells[index] or not spells[index].spell_instance:
        return false
    var spell = spells[index]
    var state = machine._get_current_state()
    var phase = machine._current_state
    if action == "scroll":
        if phase == State.NOTHING:
            returning_actor = null
        elif phase == State.PLAYER_SKILL_TARGETING:
            returning_actor = state._skill.actor
        elif phase != State.SPELL_PREVIEWING or machine.engine.selected_spell == spell:
            return false
        state.register_spell_hovered(spell)
        return machine._current_state == State.SPELL_PREVIEWING and machine.engine.selected_spell == spell
    if phase != State.SPELL_PREVIEWING or machine.engine.selected_spell != spell:
        return false
    if action == "cast":
        if not spell.spell_instance.can_be_casted():
            return false
        last_action = "P%d / %s" % [seat, spell.spell_data.id]
        returning_actor = null
        resume_targeting = owner != 0
        state.register_spell_casted(spell)
        return true
    machine.hud.action_panel.clear_spell_hover()
    state.register_spell_unhovered()
    # Hovering a Scroll temporarily cancels native targeting. Restore the
    # delegated champion when the pointer leaves without spending the Scroll.
    if is_instance_valid(returning_actor) and returning_actor.has_usable_skill():
        var tile = machine.context.map_controller.get_unit_tile(returning_actor)
        if tile:
            owner = seat
            machine.map.set_hovered_tile(tile)
            machine._on_map_tile_pressed(tile)
    returning_actor = null
    return true

func valid_target(state) -> bool:
    return (hovered >= 0 and not state._is_waiting_on_simulation
        and state._skill.is_in_valid_targeting_state() and state._skill.selected_tile == targets[hovered])

static func random_state() -> Array:
    var rng = Player.run_state.rng
    return [str(rng.global_seed), str(rng.world.state), str(rng.reward.state), str(rng.battle.state)]

static func restore_random(values: Array):
    Player.run_state.rng.restore(int(values[0]), int(values[1]), int(values[2]), int(values[3]))

# This record is computed from each process's own units, inventory and board.
# Never use frame counters, object IDs, translated text or screen positions.
func record() -> Dictionary:
    var units := []
    for unit in machine.context.units.get_all_units(true):
        var effects := []
        for effect in unit.modifiers.get_all_instances():
            effects.append([effect.data.id, effect.value])
        var skills := []
        for skill in unit.get_all_skills():
            skills.append([skill.data.id, skill.has_been_used_this_turn])
        units.append([unit.job.id, unit.current_health, unit.coordinates.x, unit.coordinates.y, effects, skills])
    var obstacles := []
    for i in targets.size():
        if targets[i].obstacle_sprite != null:
            obstacles.append(i)
    var inventory = Player.run_state.inventory
    var scrolls := []
    for spell in inventory.spells:
        scrolls.append(spell.spell_data.id if spell and spell.spell_data else "")
    var data := {"turn": machine.context.battle.turn_number, "owner": owner, "assigned": assigned,
        "level": Player.run_state.level_index, "xp": Player.run_state.exp_total,
        "region": Player.run_state.graph_index, "completed": Player.run_state.completed_node_count,
        "upgrades": inventory.equipped_upgrades.map(func(u): return [u.owner.id, u.passive_data.id]),
        "available": available().keys(), "phase": State.keys()[machine._current_state], "units": units,
        "last": last_action, "rng": random_state(), "hover": hovered, "obstacles": obstacles,
        "leader": inventory.leader_index, "scrolls": scrolls}
    if machine._current_state == State.PLAYER_SKILL_TARGETING:
        var state = machine._get_current_state()
        data.skill = state._skill.data.id
        data.valid = valid_target(state)
        data.path = []
        for tile in state._skill.get_copy_of_previous_path():
            data.path.append(targets.find(tile))
    if machine._current_state == State.SPELL_PREVIEWING:
        data.spell = machine.engine.selected_spell.spell_data.id
        data.slot = scroll_input.selected()
        data.castable = machine.engine.selected_spell.spell_instance.can_be_casted()
    return data

func add_controls(data):
    if owner and machine._current_state == State.NOTHING:
        data.can_target = _movable().has(assigned)
    if not data.has("skill"):
        return
    var centers := []
    var transform := machine.map.get_global_transform_with_canvas()
    for tile in targets:
        var point := Vector2i(transform * tile.space_position)
        centers.append([point.x, point.y])
    data.tiles = centers
    data.skills = machine._get_current_state()._skill.actor.get_all_skills().size()
