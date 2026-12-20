# Arena Warden acceptance probe.
# This complete example requires the Arena Warden reference mod.
# Adapt the relevant setup, game actions and assertions for other mods.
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
    printerr("OBS picker ARENA_WARDEN_JOB 16/16")
    if not check_localization(job):
        return fail_check("localized names or card descriptions")
    printerr("OBS Warden cards en zh zh_TW en")
    await check_combat(job)

func check_localization(job: GameChampionJob) -> bool:
    var card = load("res://ui/action_panel/action_description_card.tscn").instantiate()
    add_child(card)
    var original_locale = PlayerPreferences.locale
    var passed = true
    # Use the same preference setter as the in-game language selector.
    for sample in [
        ["en", "Arena Warden", "Shield Check", "Answer the Bell", "arena veteran", "extra damage", "Revenge"],
        ["zh", "竞技场守卫", "盾撞", "铃响反击", "坚守阵线", "额外受到1点伤害", "复仇"],
        ["zh_TW", "競技場守衛", "盾撞", "鈴響反擊", "堅守陣線", "額外受到1點傷害", "復仇"],
        ["en", "Arena Warden", "Shield Check", "Answer the Bell", "arena veteran", "extra damage", "Revenge"],
    ]:
        PlayerPreferences.locale = sample[0]
        card.show_basic_description(job)
        passed = passed and card.name_label.text == sample[1] and sample[4] in card.description_label.get_parsed_text()
        card.show_ability_data_description(job.skill_data)
        passed = passed and card.name_label.text == sample[2] and sample[5] in card.description_label.get_parsed_text()
        card.show_ability_data_description(job.signature_spell)
        var description = card.description_label.get_parsed_text()
        passed = passed and card.name_label.text == sample[3] and sample[6] in description and "{" not in description
        if not passed:
            printerr("Localized card mismatch in ", sample[0])
            break
    PlayerPreferences.locale = original_locale
    card.queue_free()
    return passed

func check_combat(job: GameChampionJob) -> void:
    var member = PlayerTeamMember.create_from_job(job)
    var gladiator = load("res://content/champions/gladiator/gladiator_job.tres")
    var guard = load("res://content/champions/bastion/spells/guard/guard.tres")
    var scroll = job.signature_spell
    if job.skill_data.id != "ARENA_WARDEN_SHIELD_CHECK" or scroll.id != "ARENA_WARDEN_ANSWER_THE_BELL":
        return fail_check("missing Warden Move or Scroll")
    if guard.modifier_template_1.modifier_data != GameData.PROTECT_MODIFIER or gladiator.spell_pool.has(scroll):
        return fail_check("changed a donor resource")
    if not GameData.get_all_spells().has(scroll) or GameData.get_common_spells().has(scroll):
        return fail_check("incorrect Scroll registry")
    var inventory = PlayerInventory.new()
    inventory.add_team_member(member)
    var excluded: Array[GameSpell] = []
    excluded.assign(GameData.get_all_spells().filter(func(s): return s != scroll))
    var drawn = Player.get_spell_at_level(1, excluded, inventory)
    if drawn == null or drawn.spell_data != scroll:
        return fail_check("level 1 Scroll draw")

    var ctx = EngineContext.build_for_simulation(self, Player.run_state.rng, GameData.WORLD.scenario_set.list[0])
    var terrain = GameData.WORLD.biomes[0].map_prefab.instantiate()
    add_child(terrain)
    var board = MapController.new(terrain, ctx.units)
    board.initialize_map(GameData.WORLD.scenario_set.list[0].map)
    ctx.map_controller.copy(board)
    ctx.battle.start(inventory)
    var open_tiles = ctx.map_controller.get_all_tiles().filter(func(tile):
        return tile.coordinates != Vector2i.ZERO and tile.can_be_occupied()
    )
    if open_tiles.is_empty():
        return fail_check("no open starting tile")
    var start = open_tiles[0]
    var actor = ctx.factory.create_champion(member, start.coordinates, inventory)
    actor.skill.reset_targeting_state()
    var path = []
    for tile in actor.skill.available_tiles:
        var trial = ctx.pathing.shift_path_to_tile(actor, tile)
        if trial.size() == 2 and not trial.any(func(t): return t.coordinates == Vector2i.ZERO):
            path = trial
            break
    if path.is_empty():
        return fail_check("no two-step path")
    var enemy = ctx.factory.create_enemy(load("res://content/enemies/giant/giant_job.tres"), path[0].coordinates)
    var ally_member = PlayerTeamMember.create_from_job(gladiator)
    inventory.add_team_member(ally_member)
    var ally = ctx.factory.create_champion(ally_member, path[1].coordinates, inventory)
    var move = actor.skill
    var end = path[1]
    move.reset_targeting_state()
    move.update_movement(end)
    move.update_impacts(end)
    if not move.impacted_units.has(enemy) or not move.impacted_units.has(ally):
        return fail_check("displacement targets")
    # The enemy occupies the first tile. The allied Champion occupies the second.
    var enemy_damage = 2
    var ally_damage = 2
    var enemy_hp = enemy.current_health
    var ally_hp = ally.current_health
    var moved = await move.execute(Event.SkillExecution.new(move))
    if not moved or actor.coordinates != end.coordinates:
        return fail_check("Move did not reach the selected tile")
    if enemy_hp - enemy.current_health != enemy_damage or ally_hp - ally.current_health != ally_damage:
        return fail_check("unexpected damage after displacement")
    printerr("OBS Shield Check enemy damage %s ally damage %s" % [enemy_damage, ally_damage])

    inventory.add_spell(drawn)
    ctx.factory.create_spell_instance(drawn)
    drawn.spell_instance.reset_targeting_state()
    if drawn.spell_instance.assisted_units != [ally]:
        return fail_check("Scroll targeting")
    var cast = await ctx.command.cast_spell(Event.SpellCast.new(drawn.spell_instance), drawn)
    if not cast or inventory.has_spell(scroll):
        return fail_check("Scroll consumption")
    if not ally.modifiers.has_value(GameData.REVENGE_MODIFIER) or actor.modifiers.has_value(GameData.REVENGE_MODIFIER):
        return fail_check("Scroll effect")
    drawn.spell_instance.reset_targeting_state()
    if drawn.spell_instance.assisted_units != [actor]:
        return fail_check("Scroll eligibility after first cast")
    printerr("OBS Answer the Bell grants Revenge, consumes Scroll and updates eligible targets")
    printerr("CHECK PASS")
    get_tree().quit(0)

func fail_check(reason: String) -> void:
    printerr("CHECK FAIL ", reason)
    get_tree().quit(1)
