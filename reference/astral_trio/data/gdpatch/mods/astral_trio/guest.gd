extends RefCounted

# Use a temporary player and the native scene without the campaign's save,
# achievement or reward callbacks. Only the host advances the campaign.
var gsm: GameStateMachine
var profile: PlayerProfile
var history: PlayerHistory
var original_run: PlayerRunState
var picker: TeamBuildingScene
var scene: BattleScene

func enter(machine: GameStateMachine):
    gsm = machine
    profile = Player.profile
    history = Player.history
    original_run = Player.run_state
    gsm._states[gsm._current_state].exit()
    Player.profile = PlayerProfile.new()
    Player.history = PlayerHistory.new()
    for tutorial in GameData.get_all_tutorials():
        Player.profile.record_viewed_tutorial(tutorial)
    Player.reset_run_state()
    gsm.controller.hud.clear_fade()
    gsm.controller.hud.toggle_visibility_of_run_elements(true)
    AstraInput.pause_input()

func lobby(data: Dictionary):
    if not is_instance_valid(picker):
        for key in data.unlocks:
            Player.profile.past_achievements[key] = true
        picker = GameState_SelectingTeamMembers.TEAM_SELECT_SCENE_PREFAB.instantiate()
        gsm.controller.add_child(picker)
        picker.initialize_team_building(gsm.controller.hud, Player.run_state.inventory)
        picker.start_selection()
    for i in 3:
        var col = picker.role_columns[i]
        for unit in col.unit_list:
            if unit.job.id == data.job_ids[i] and col.selected_unit != unit:
                col.selected_unit = unit

func clear_scene():
    if is_instance_valid(picker):
        picker.queue_free()
        picker = null
        gsm.controller.hud.reset_all_engine_dependent_elements()
    if is_instance_valid(scene):
        scene.tear_down_current_scenario()
        scene.queue_free()
        scene = null

func start(op: Dictionary) -> bool:
    var run = PlayerRunState.new()
    if not run.load_persisted_data_dictionary(op.run):
        return false
    clear_scene()
    Player.run_state = run
    var hud = gsm.controller.hud
    hud.header.update_progress(run, false)
    hud.header.update_team_members(run.inventory)
    hud.action_panel.player_hud.update_spell_slots(run.inventory.spells)
    scene = GameState_FightingBattle.BATTLE_SCENE_PREFAB.instantiate()
    gsm.controller.add_child(scene)
    scene.initialize_battle_scenario(hud, op.instant)
    scene.set_process_unhandled_input(false)
    hud.clear_fade()
    return true

func isolate_rewards(machine: BattleStateMachine):
    # Camp choices and their writes belong to the host. A fresh battle command
    # supplies the new inventory and map when the host leaves camp.
    for id in [BattleState.StateId.VIEWING_VICTORY, BattleState.StateId.VIEWING_DEFEAT, BattleState.StateId.VIEWING_CONCLUSION]:
        var idle = BattleState.new()
        machine.add_child(idle)
        idle.initialize_state(machine.engine, machine.context, machine.map, machine.hud)
        machine._states[id] = idle
    for tutorial in GameData.get_all_tutorials():
        machine.context.battle.viewed_tutorials[tutorial.id] = true

func leave():
    clear_scene()
    Player.profile = profile
    Player.history = history
    Player.run_state = original_run
    AstraInput.resume_input()
    gsm.controller.hud.header.toggle_battle_elements(false)
    gsm._change_state(GameState.StateId.MAIN_MENU)
