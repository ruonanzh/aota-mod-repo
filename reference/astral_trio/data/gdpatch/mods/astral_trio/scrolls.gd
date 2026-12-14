extends RefCounted

# Keep the native PlayerPanel and its buttons. Only the battle machine's
# three signal connections are replaced while the room owns combat.
const State = BattleState.StateId
const NONE = -2
const CLEAR = -1

var machine: BattleStateMachine
var hud: PlayerPanel
var enabled := false
var replaying := false
var desired := NONE
var confirm := false
var requested := CLEAR
var pointer_slot := CLEAR
var filters := []

func attach(target: BattleStateMachine):
    machine = target
    hud = machine.hud.action_panel.player_hud
    # Guest input is guarded by a full-viewport Control. Feed the exact same
    # native hit areas on both seats and ignore focus-driven mouse exits.
    for button in hud.spell_buttons:
        filters.append(button.mouse_filter)
        button.mouse_filter = Control.MOUSE_FILTER_IGNORE
    hud.spell_hovered.disconnect(machine._on_spell_hovered)
    hud.spell_unhovered.disconnect(machine._on_spell_unhovered)
    hud.spell_casted.disconnect(machine._on_spell_casted)
    hud.spell_hovered.connect(_hover)
    hud.spell_unhovered.connect(_clear)
    hud.spell_casted.connect(_press)

func detach():
    enabled = false
    reset()
    if is_instance_valid(hud):
        for i in filters.size():
            hud.spell_buttons[i].mouse_filter = filters[i]
        hud.spell_hovered.disconnect(_hover)
        hud.spell_unhovered.disconnect(_clear)
        hud.spell_casted.disconnect(_press)
        hud.spell_hovered.connect(machine._on_spell_hovered)
        hud.spell_unhovered.connect(machine._on_spell_unhovered)
        hud.spell_casted.connect(machine._on_spell_casted)
    filters.clear()
    pointer_slot = CLEAR
    hud = null
    machine = null

func reset():
    desired = NONE
    confirm = false
    requested = CLEAR

func _hover(spell):
    if enabled and not replaying and not confirm:
        desired = hud.spell_list.find(spell)

func _clear():
    if enabled and not replaying and not confirm:
        desired = CLEAR

func _press(spell):
    if enabled and not replaying:
        desired = hud.spell_list.find(spell)
        confirm = desired >= 0

func selected() -> int:
    if machine._current_state != State.SPELL_PREVIEWING:
        return CLEAR
    return machine.context.battle.inventory.spells.find(machine.engine.selected_spell)

func pointer(event: InputEvent) -> bool:
    if not enabled or not hud.is_visible_in_tree():
        return false
    if not (event is InputEventMouseMotion or event is InputEventMouseButton):
        return false
    if event is InputEventMouseButton and event.button_index != MOUSE_BUTTON_LEFT:
        return false
    for i in hud.spell_buttons.size():
        var button = hud.spell_buttons[i]
        if not button.is_enabled or not button.is_visible_in_tree():
            continue
        var local = button.get_global_transform_with_canvas().affine_inverse() * event.position
        if not Rect2(Vector2.ZERO, button.size).has_point(local):
            continue
        pointer_slot = i
        if not button.is_hovered:
            button.is_hovered = true
        if event is InputEventMouseButton and not event.pressed:
            button.press()
        return true
    if pointer_slot != CLEAR and event is InputEventMouseMotion:
        var previous = hud.spell_buttons[pointer_slot]
        pointer_slot = CLEAR
        if previous.is_hovered:
            previous.is_hovered = false
    return false

func _guest_selection():
    # AstraInput is paused for guests. Read only the game's Scroll actions.
    var direction = AstraInput.get_scroll_vector_this_frame(true)
    var index := [Vector2.LEFT, Vector2.UP, Vector2.DOWN, Vector2.RIGHT].find(direction)
    if AstraInput.is_action_just_released(AstraInput.DIGITAL_ACTION_CYCLE_SCROLL, true):
        for step in range(1, hud.spell_buttons.size() + 1):
            var candidate = (hud.get_hovered_spell_index() + step) % hud.spell_buttons.size()
            if hud.spell_buttons[candidate].is_enabled:
                index = candidate
                break
    if index >= 0 and index < hud.spell_buttons.size() and hud.spell_buttons[index].is_enabled:
        machine.hud.action_panel.force_select_spell_index(index)

func tick(room, owner: int, blocked: bool, submit: Callable):
    var phase = machine._current_state
    var actor = 1 if phase == State.NOTHING else owner
    enabled = not blocked and actor == room.seat and phase in [
        State.NOTHING, State.PLAYER_SKILL_TARGETING, State.SPELL_PREVIEWING]
    if hud.allow_spell_switching != enabled:
        hud.allow_spell_switching = enabled
    if not enabled:
        pointer_slot = CLEAR
        reset()
        return
    if room.seat > 1:
        _guest_selection()
    if phase in [State.SPELL_PREVIEWING, State.PLAYER_SKILL_TARGETING] and machine._get_current_state()._is_waiting_on_simulation:
        return
    var current := selected()
    if current >= 0 or desired >= 0:
        if AstraInput.is_action_just_released(AstraInput.DIGITAL_ACTION_CANCEL, true):
            desired = CLEAR
            confirm = false
        elif AstraInput.is_action_just_released(AstraInput.DIGITAL_ACTION_CONFIRM, true):
            if desired == NONE:
                desired = current
            confirm = desired >= 0
    if desired == NONE or room.waiting or not room.active.is_empty():
        return
    # Wait for native simulation only. Preview traffic never owns an ACK.
    if desired >= 0 and desired != current:
        if requested == desired:
            # A rejected preview must never retry against a later inventory.
            reset()
            return
        var index := desired
        if confirm:
            requested = index
        else:
            desired = NONE
        submit.call("scroll", index)
        return
    var cast := confirm
    var cancel := desired == CLEAR
    reset()
    if current < 0:
        return
    if cancel:
        submit.call("unscroll", current)
    elif cast and machine.engine.selected_spell.spell_instance.can_be_casted():
        submit.call("cast", current)
