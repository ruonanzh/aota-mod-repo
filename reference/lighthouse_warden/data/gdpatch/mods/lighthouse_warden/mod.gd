extends Node

const JOB_ID := "LIGHTHOUSE_WARDEN_JOB"
const BASE_JOB_PATH := "res://content/champions/bastion/bastion_job.tres"
const KNIGHT_ROLE_ID := "KNIGHT_ROLE"
const SLOT_NAME := "LighthouseWardenSlot"

var warden: GameChampionJob
var catalog: TranslationDomain

func _ready() -> void:
    catalog = TranslationServer.get_or_add_domain(&"lighthouse_warden")
    for locale in ["zh", "zh_TW"]:
        catalog.add_translation(load("res://gdpatch/mods/lighthouse_warden/i18n/%s.po" % locale))
    PlayerPreferences.locale_changed.connect(_refresh_text)
    get_tree().node_added.connect(_on_node_added)

func _refresh_text() -> void:
    if warden == null:
        return
    # GameDataResource returns name directly for resources with a forced_id.
    warden.name = catalog.translate("Lighthouse Warden")
    warden.description = catalog.translate("A knight who keeps the lighthouse burning through the darkest nights.")

func _register_warden() -> void:
    var data = load("res://src/GameData.gd")
    var base: GameChampionJob = load(BASE_JOB_PATH)
    if warden == null:
        warden = base.duplicate(false)
        warden.forced_id = JOB_ID
        warden.name_plural = ""
        warden.base_max_health = 14
        warden.unlock_achievement = null
        warden.unlock_override = ""
        _refresh_text()

    if not data.get_all_champion_jobs().has(warden):
        data.get_all_champion_jobs().append(warden)
    # Reuse Bastion's leader configuration and unit assets for this champion.
    data.FULL_CONFIG.champion_to_config_map[warden] = data.FULL_CONFIG.champion_to_config_map[base]
    data.CONFIG.champion_to_config_map[warden] = data.FULL_CONFIG.champion_to_config_map[base]
    print("[Lighthouse Warden] roster=", data.get_all_champion_jobs().size(), " hp=", warden.base_max_health, " id=", warden.id)

func _on_node_added(node: Node) -> void:
    if node.get_script() == null:
        return
    var script_path: String = node.get_script().resource_path
    if script_path == "res://src/game_state/GameController.gd":
        _register_warden()
        return
    if script_path != "res://scenes/run_start/RoleSelectionColumn.gd":
        return
    if node.role == null or node.role.id != KNIGHT_ROLE_ID:
        return
    if node.champion_buttons.is_empty():
        return
    for existing in node.champion_buttons:
        if existing.name == SLOT_NAME:
            return
    var template = node.champion_buttons.back()
    var button = template.duplicate()
    button.name = SLOT_NAME
    var list = template.get_parent()
    list.add_child(button)
    list.move_child(button, 0)
    node.champion_buttons.append(button)
    # Five buttons are taller than the knight column. Match the reference layout.
    var fit_buttons = func() -> void:
        list.pivot_offset = Vector2(list.size.x * 0.5, list.size.y)
        list.scale = Vector2.ONE * 0.78
    list.resized.connect(fit_buttons)
    fit_buttons.call()
