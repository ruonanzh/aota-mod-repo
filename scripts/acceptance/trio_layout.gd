extends Node

# Measure in viewport pixels, including animated transforms and overhanging
# artwork. The four Scroll buttons have 32px hit boxes and 54px ornaments.
var mod
var visits := {}
var issues := {}
var motion := {}
var frames := 0

func _ready():
    process_mode = Node.PROCESS_MODE_ALWAYS
    process_priority = 1000
    RenderingServer.frame_pre_draw.connect(_check_anchors)

func _check_anchors():
    if not is_instance_valid(mod):
        return
    for marker in mod.panel.markers:
        if not marker.is_visible_in_tree() or not is_instance_valid(marker.anchor):
            continue
        var sprite = marker.anchor
        var head = sprite.get_global_transform_with_canvas() * Vector2(0, sprite.visual_top_offset.y)
        var delta = head - (marker.position + Vector2(7, 24))
        check(absf(delta.x) <= 0.51 and absf(delta.y) <= 0.51, "marker drift " + str(marker.name))

func bounds(node):
    return node.get_global_transform_with_canvas() * Rect2(Vector2.ZERO, node.size)

func check(condition, message):
    if not condition and not issues.has(message):
        issues[message] = true
        printerr("LAYOUT ISSUE ", message)

func _process(_delta):
    if not is_instance_valid(mod):
        return
    var panel = mod.panel
    var phase = mod.state.get("phase", mod.mode)
    var active := []
    var native := []
    var portraits := []
    var hud = get_tree().current_scene.hud
    if hud.header.blocking_background.visible or hud.header.map_button.map_background.is_visible_in_tree():
        if not mod.guest:
            check(not panel.visible, "multiplayer panel over native modal")
    if not panel.visible:
        return
    if phase in ["camp", "finish"]:
        check(not panel.backdrop.visible and is_instance_valid(mod.guest.scene), "camp obscures scene")
        check(panel.dialog.position.y >= 243 and panel.dialog.get_rect().get_center().x == 320, "camp position")
    var action = hud.action_panel
    var view = get_viewport().get_visible_rect()
    if not panel.backdrop.visible:
        if phase == "menu":
            var menu = get_tree().current_scene.game_state_machine._states[GameState.StateId.MAIN_MENU]._main_menu_screen
            if is_instance_valid(menu):
                for original in menu.all_buttons:
                    if original.is_visible_in_tree():
                        native.append(bounds(original))
        for button in action.player_hud.spell_buttons:
            if button.is_visible_in_tree():
                native.append(bounds(button).grow(11))
        if action.player_hud.is_visible_in_tree():
            native.append(Rect2(550, 240, 90, 20))
        if action.description_card.is_visible_in_tree():
            native.append(bounds(action.description_card))
        if is_instance_valid(mod.picker) and mod.picker.is_inside_tree():
            for button in [mod.picker.randomize_button, mod.picker.confirm_button]:
                if button.is_visible_in_tree():
                    native.append(bounds(button))
            for col in mod.picker.role_columns:
                for button in col.champion_buttons:
                    if button.is_visible_in_tree():
                        portraits.append(bounds(button))
        if is_instance_valid(mod.battle.machine):
            native.append(Rect2(458, 0, 182, 50))
            for target in mod.state.get("tiles", []):
                check(target[0] < panel.RAIL, "action obscures a target")
            for unit in mod.battle.machine.context.units.get_all_units():
                var bar = hud._unit_to_hud_map.get(unit)
                if bar and bar.health_bar.is_visible_in_tree():
                    native.append(bounds(bar.health_bar))
    var elements = panel.controls.values() + [panel.address, panel.pin] + panel.markers
    var count := 0
    for element in elements:
        if not element.is_visible_in_tree():
            continue
        var box = bounds(element)
        if element in panel.markers:
            count += 1
            motion[element.BOB[element.frame]] = true
            check(element.mouse_filter == Control.MOUSE_FILTER_IGNORE, "marker intercepts input")
        elif mod.state.has("turn"):
            check(box.end.y <= 236, "action in Scroll area " + str(element.name))
            if element.name != "notice":
                check(box.position.x > 560, "action on map " + str(element.name))
        check(view.encloses(box), "outside viewport " + str(element.name))
        for other in active:
            check(not bounds(other).intersects(box), "%s overlaps %s at %s" % [element.name, other.name, phase])
        for other in native:
            if box.intersects(other):
                check(false, "%s overlaps native at %s %s %s" % [element.name, phase, box, other])
        # Lobby markers may overhang the original portrait grid.
        if not element in panel.markers:
            for portrait in portraits:
                check(not box.intersects(portrait), "%s overlaps portrait at %s" % [element.name, phase])
        active.append(element)
    if phase == "NOTHING" and not mod.state.paused and mod.state.available.size() > 0:
        check(count > 0, "no battle markers")
    if phase == "NOTHING" and not mod.state.owner and mod.state.available.is_empty():
        check(count == 0, "markers over next turn control")
    if phase == "lobby":
        check(count == mod.state.online.size(), "wrong lobby marker count")
    var key = str([phase, count, active.map(func(c): return c.name)])
    if not visits.has(key):
        visits[key] = true
        printerr("LAYOUT ", key)
    frames += 1

func _exit_tree():
    printerr("LAYOUT frames=", frames, " positions=", motion.keys(), " issues=", issues.size())
