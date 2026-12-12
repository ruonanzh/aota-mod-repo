extends Node

func _ready() -> void:
    await get_tree().process_frame
    var scene = get_tree().current_scene
    var data = load("res://src/GameData.gd")
    var bastion = load("res://content/champions/bastion/bastion_job.tres")
    var jobs = data.get_all_champion_jobs().filter(func(job): return job.id == "LIGHTHOUSE_WARDEN_JOB")
    if jobs.size() != 1 or not data.get_all_champion_jobs().has(bastion):
        return fail("missing or duplicated job in the roster")

    var warden = jobs[0]
    if warden == bastion or warden.role.id != "KNIGHT_ROLE" or warden.base_max_health != 14:
        return fail("expected a separate Knight job with 14 base health")
    for field in ["skill_data", "signature_spell", "spell_pool", "portrait_large", "icon_48x48", "icon_16x16"]:
        if warden.get(field) != bastion.get(field):
            return fail("does not reuse Bastion's " + field)

    Player.reset_run_state()
    var picker = load("res://scenes/run_start/team_building_scene.tscn").instantiate()
    scene.add_child(picker)
    picker.initialize_team_building(scene.get_node("HUD"), Player.run_state.inventory)
    picker.start_selection()
    var columns = picker.role_columns.filter(func(entry): return entry.role == warden.role)
    var unit = picker._job_to_unit_map.get(warden)
    if columns.size() != 1 or unit == null:
        return fail("missing Knight column or Lighthouse Warden picker unit")
    var column = columns[0]
    var index = column.unit_list.find(unit)
    if index < 0 or index >= column.champion_buttons.size():
        return fail("missing Lighthouse Warden button")
    var button = column.champion_buttons[index]
    if column.champion_buttons.size() != 5 or button.name != "LighthouseWardenSlot":
        return fail("expected the added Knight button alongside the stock roster")
    button.press()
    if column.selected_unit != unit or unit.current_health != 14 or unit.max_health != 14:
        return fail("picker did not select Lighthouse Warden at 14/14 health")

    printerr("OBS picker LIGHTHOUSE_WARDEN_JOB 14/14. Bastion Move, Scroll and portraits reused.")
    printerr("CHECK PASS")
    get_tree().quit()

func fail(reason: String) -> void:
    printerr("CHECK FAIL ", reason)
    get_tree().quit(1)
