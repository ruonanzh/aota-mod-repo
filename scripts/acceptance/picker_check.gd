extends Node

func _ready() -> void:
    get_tree().process_frame.connect(check_roster, CONNECT_ONE_SHOT)

func check_roster() -> void:
    var data = load("res://src/GameData.gd")
    var player = get_node("/root/Player")
    player.reset_run_state()
    var picker = load("res://scenes/run_start/team_building_scene.tscn").instantiate()
    get_tree().current_scene.add_child(picker)
    picker.initialize_team_building(get_tree().current_scene.get_node("HUD"), player.run_state.inventory)
    picker.start_selection()
    var job = null
    for candidate in data.get_all_champion_jobs():
        if candidate.id == "ARENA_WARDEN_JOB":
            job = candidate
    if job == null or not picker._job_to_unit_map.has(job):
        print("CHECK FAIL missing Warden")
        get_tree().quit(1)
        return
    var column = picker.role_columns[2]
    var unit = picker._job_to_unit_map[job]
    var index = column.unit_list.find(unit)
    if index < 0 or index >= column.champion_buttons.size():
        print("CHECK FAIL missing selection button")
        get_tree().quit(1)
        return
    column.champion_buttons[index].press()
    if column.selected_unit != unit or unit.current_health != 16 or unit.max_health != 16:
        print("CHECK FAIL selection or health mismatch")
        get_tree().quit(1)
        return
    printerr("CHECK PASS picker ARENA_WARDEN_JOB 16/16")
    get_tree().quit()
