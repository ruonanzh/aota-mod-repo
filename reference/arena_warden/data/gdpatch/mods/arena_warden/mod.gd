extends Node

func _ready() -> void:
    var data = load("res://src/GameData.gd")
    var base = load("res://content/champions/gladiator/gladiator_job.tres")
    var jobs = data.get_all_champion_jobs()
    var warden = base.duplicate(false)
    warden.forced_id = "ARENA_WARDEN_JOB"
    warden.name = "Arena Warden"
    warden.description = "An arena veteran who holds the line."
    warden.base_max_health = 16
    warden.unlock_achievement = null
    warden.unlock_override = ""
    jobs.append(warden)
    get_tree().node_added.connect(_on_node_added)
    data.FULL_CONFIG.champion_to_config_map[warden] = data.FULL_CONFIG.champion_to_config_map[base]
    data.CONFIG.champion_to_config_map[warden] = data.FULL_CONFIG.champion_to_config_map[base]
    print("[Arena Warden] roster=",data.get_all_champion_jobs().size(), " id=",warden.id)

func _on_node_added(node: Node) -> void:
    if node.get_script() == null or node.get_script().resource_path != "res://scenes/run_start/RoleSelectionColumn.gd":
        return
    if node.role == null or node.role.id != "ROGUE_ROLE":
        return
    var template = node.champion_buttons.back()
    var button = template.duplicate()
    button.name = "ArenaWardenSlot"
    var list = template.get_parent()
    list.add_child(button)
    list.move_child(button, 0)
    node.champion_buttons.append(button)
    var fit_buttons = func():
        list.pivot_offset = Vector2(list.size.x * 0.5, list.size.y)
        list.scale = Vector2.ONE * 0.78
    list.resized.connect(fit_buttons)
    fit_buttons.call()
