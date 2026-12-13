extends RefCounted

# Preserve native combat, animations, rewards and all three RNG streams on 1P.
# Only replace the choice of actor and the remote targeting inputs.
const State = BattleState.StateId
var machine: BattleStateMachine
var owner := 0
var candidate := 0
var epoch := 0
var remote := false
var last_action := ""
var targets := []
var hovered := -1
var paused := false

func attach(next: BattleStateMachine):
    detach()
    machine = next
    machine.entering.connect(_entered)
    machine.tree_exiting.connect(detach)
    last_action = ""
    machine.map.tile_pressed.disconnect(machine._on_map_tile_pressed)
    machine.map.tile_pressed.connect(_pressed)
    targets = machine.map.get_all_tiles().duplicate()
    _entered(machine._current_state)

func detach():
    if is_instance_valid(machine):
        _protect(false)
        machine.entering.disconnect(_entered)
        machine.tree_exiting.disconnect(detach)
        if is_instance_valid(machine.map):
            machine.map.tile_pressed.disconnect(_pressed)
            machine.map.tile_pressed.connect(machine._on_map_tile_pressed)
    machine = null
    owner = 0
    candidate = 0
    remote = false
    targets.clear()
    epoch += 1

func _entered(state):
    epoch += 1
    hovered = -1
    if remote and state == State.SPELL_PREVIEWING:
        return
    if state != State.PLAYER_SKILL_TARGETING:
        owner = 0
        candidate = 0
        _protect(false)

func _protect(enabled: bool):
    if remote == enabled:
        return
    remote = enabled
    if is_instance_valid(machine.get_parent()):
        machine.get_parent().set_physics_process(not enabled)
    if is_instance_valid(machine.map):
        machine.map.set_process_unhandled_input(not enabled)
    var panel = machine.hud.action_panel
    panel.player_hud.set_block_signals(enabled)
    panel.unit_hud.set_block_signals(enabled)

func _pressed(tile):
    if remote:
        return
    if machine._current_state == State.NOTHING and tile.unit is UnitChampion:
        var slot := role(tile.unit)
        if available().has(slot):
            candidate = slot
        return
    machine._on_map_tile_pressed(tile)

func role(unit) -> int:
    return GameData.CHAMPION_ROLES.find(unit.job.role) + 1

func available() -> Dictionary:
    var choices := {}
    if machine._current_state == State.NOTHING and machine.context.battle.is_running():
        for unit in machine.context.units.get_champions():
            if unit.is_alive and unit.has_usable_skill():
                choices[role(unit)] = unit
    return choices

func blocked() -> bool:
    var state = machine._get_current_state()
    return AstraInput.is_input_paused() or machine.get_tree().paused or (state._tutorial_view != null and state._tutorial_view.is_showing)

func tick():
    var stop := blocked()
    if paused != stop:
        paused = stop
        epoch += 1
    if stop:
        return
    if remote:
        # Native polling is suspended for the guest. Retain the host's restart.
        machine._get_current_state()._process_turn_restart_input()
    elif machine._current_state == State.NOTHING:
        var choices := available()
        machine.hud.action_panel.should_show_champion_cycle_prompts = false
        if not choices.has(candidate):
            candidate = 0 if choices.is_empty() else choices.keys()[0]

func handle(seat: int, action: String, value: int, online: Array) -> bool:
    if blocked():
        return false
    var choices := available()
    if seat == 1 and choices.has(value):
        if action == "pick":
            candidate = value
            return true
        if action == "delegate" and candidate == value:
            var tile = machine.context.map_controller.get_unit_tile(choices[value])
            if tile == null or tile.unit != choices[value]:
                return false
            owner = value if value in online else 1
            machine.map.set_hovered_tile(tile)
            machine._on_map_tile_pressed(tile)
            if machine._current_state != State.PLAYER_SKILL_TARGETING:
                owner = 0
                return false
            _protect(owner != 1)
            last_action = "P%d / %s" % [owner, choices[value].job.id]
            return true
    if not remote or seat != owner:
        return false
    var state = machine._get_current_state()
    if state._is_waiting_on_simulation:
        return false
    if machine._current_state == State.SPELL_PREVIEWING:
        if action == "cancel":
            machine.hud.action_panel.player_hud.clear_button_hover()
            state.register_spell_unhovered()
            return true
        if action == "cast" and machine.engine.selected_spell.spell_instance.can_be_casted():
            last_action = "P%d / %s" % [seat, machine.engine.selected_spell.spell_data.id]
            state.register_spell_casted(machine.engine.selected_spell)
            return true
        return false
    if machine._current_state != State.PLAYER_SKILL_TARGETING or role(state._skill.actor) != seat:
        return false
    if action == "cancel":
        state._cancel_targeting(BattleState.EventId.PLAYER_SKILL_CANCELED)
        return true
    if action == "scroll":
        var spells = machine.context.battle.inventory.spells
        if value < 0 or value >= spells.size() or not spells[value] or not spells[value].spell_instance:
            return false
        state.register_spell_hovered(spells[value])
        return machine._current_state == State.SPELL_PREVIEWING
    if action == "skill":
        var skills = state._skill.actor.get_all_skills()
        if value < 0 or value >= skills.size() or not skills[value].can_be_used():
            return false
        machine.hud.action_panel.unit_hud.select_skill_at_index(value, true)
        state._on_skill_selected(skills[value])
        epoch += 1
        hovered = -1
        return true
    if value < 0 or value >= targets.size():
        return false
    var tile = targets[value]
    if action == "hover":
        if state._previous_update_frame == Engine.get_process_frames():
            return false
        machine.map.set_hovered_tile(tile)
        hovered = value
        return true
    if action != "move" or value != hovered or not state._skill.is_in_valid_targeting_state() or state._skill.selected_tile != tile:
        return false
    last_action = "P%d / %s / %s" % [seat, state._skill.data.id, tile.coordinates]
    machine._on_map_tile_pressed(tile)
    return machine._current_state != State.PLAYER_SKILL_TARGETING

func reclaim():
    if remote:
        _protect(false)
        owner = 1
        epoch += 1

func snapshot() -> Dictionary:
    var units := []
    for unit in machine.context.units.get_all_units():
        units.append([unit.job.id, unit.current_health, unit.coordinates.x, unit.coordinates.y])
    var battle = machine.context.battle
    var rng = Player.run_state.rng
    var data := {"epoch": epoch, "turn": battle.turn_number, "owner": owner, "candidate": candidate,
        "available": available().keys(), "phase": State.keys()[machine._current_state], "units": units,
        "last": last_action, "rng": [str(rng.world.state), str(rng.reward.state), str(rng.battle.state)],
        "paused": paused, "hover": hovered}
    if remote and machine._current_state == State.SPELL_PREVIEWING:
        data.castable = not machine._get_current_state()._is_waiting_on_simulation and machine.engine.selected_spell.spell_instance.can_be_casted()
    elif remote:
        data.scroll_names = []
        for spell in battle.inventory.spells:
            data.scroll_names.append(spell.spell_data.tr_name() if spell and spell.spell_data else "")
        var centers := []
        var transform := machine.map.get_global_transform_with_canvas()
        for tile in targets:
            var point := Vector2i(transform * tile.space_position)
            centers.append([point.x, point.y])
        data.tiles = centers
        var state = machine._get_current_state()
        data.skills = state._skill.actor.get_all_skills().size()
        data.valid = not state._is_waiting_on_simulation and hovered >= 0 and state._skill.is_in_valid_targeting_state() and state._skill.selected_tile == targets[hovered]
    return data
