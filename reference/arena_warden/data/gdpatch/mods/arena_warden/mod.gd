extends Node

class ShieldCheck extends Skill_Gladiator:
    func _get_damage_value_for_target(target: Unit) -> int:
        var damage := super._get_damage_value_for_target(target)
        if damage > 0 and target.team == Game.Team.ENEMY:
            return damage + 1
        return damage

var warden: GameChampionJob

func _ready() -> void:
    get_tree().node_added.connect(_on_node_added)

func _register_warden() -> void:
    var data = load("res://src/GameData.gd")
    var base = load("res://content/champions/gladiator/gladiator_job.tres")
    if warden == null:
        warden = base.duplicate(false)
        warden.forced_id = "ARENA_WARDEN_JOB"
        warden.name = "Arena Warden"
        warden.description = "An arena veteran who holds the line."
        warden.base_max_health = 16
        warden.unlock_achievement = null
        warden.unlock_override = ""
        warden.skill_data = base.skill_data.duplicate(false)
        warden.skill_data.forced_id = "ARENA_WARDEN_SHIELD_CHECK"
        warden.skill_data.name = "Shield Check"
        warden.skill_data.description = base.skill_data.description + "\nDeal 1 extra damage to displaced enemies."
        warden.skill_data.logic_script = ShieldCheck

        var guard: GameSpell = load("res://content/champions/bastion/spells/guard/guard.tres")
        var scroll: GameSpell = guard.duplicate(false)
        scroll.forced_id = "ARENA_WARDEN_ANSWER_THE_BELL"
        scroll.name = "Answer the Bell"
        scroll.description = "Grant {MODIFIER1} to the lowest {HEALTH} {CHAMPION} without {REVENGE}.\n[code](Ties broken randomly.)[/code]"
        scroll.unlock_achievement = null
        scroll.unlock_override = ""
        scroll.modifier_template_1 = guard.modifier_template_1.duplicate()
        scroll.modifier_template_1.modifier_data = data.REVENGE_MODIFIER
        warden.signature_spell = scroll
        warden.spell_pool = base.spell_pool.duplicate()
        warden.spell_pool.push_front(scroll)

    # The root scene rebuilds the Scroll registry before it creates GameController.
    if not data.get_all_spells().has(warden.signature_spell):
        data.get_all_spells().append(warden.signature_spell)
    if not data.get_all_champion_skills().has(warden.skill_data):
        data.get_all_champion_skills().append(warden.skill_data)
    if not data.get_all_champion_jobs().has(warden):
        data.get_all_champion_jobs().append(warden)
    data.FULL_CONFIG.champion_to_config_map[warden] = data.FULL_CONFIG.champion_to_config_map[base]
    data.CONFIG.champion_to_config_map[warden] = data.FULL_CONFIG.champion_to_config_map[base]
    print("[Arena Warden] roster=",data.get_all_champion_jobs().size(), " id=",warden.id)

func _on_node_added(node: Node) -> void:
    if node.get_script() == null:
        return
    if node.get_script().resource_path == "res://src/game_state/GameController.gd":
        _register_warden()
        return
    if node.get_script().resource_path != "res://scenes/run_start/RoleSelectionColumn.gd":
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
