extends RefCounted

# Only the host draws rewards and commits choices. Guests restore the same
# native inventory in memory and independently read back the resulting IDs.
static func progress(run: PlayerRunState) -> Dictionary:
    var team := []
    for member in run.inventory.team_members:
        var summons := []
        for skill in member.equipped_summon_skills:
            summons.append(skill.id)
        team.append([member.job.id, summons])
    var upgrades := []
    for upgrade in run.inventory.equipped_upgrades:
        upgrades.append([upgrade.owner.id, upgrade.passive_data.id])
    var scrolls := []
    for spell in run.inventory.spells:
        scrolls.append(spell.spell_data.id if spell and spell.spell_data else "")
    var graphs := []
    for graph in run.graphs:
        graphs.append([graph.biome.id, graph.get_completed_count(), graph.reward_team_member_index])
    return {"team": team, "upgrades": upgrades, "scrolls": scrolls, "graphs": graphs,
        "leader": run.inventory.leader_index, "level": run.level_index, "xp": run.exp_total,
        "region": run.graph_index, "completed": run.completed_node_count, "won": run.is_completed,
        "lost": run.is_lost, "rng": [str(run.rng.global_seed), str(run.rng.world.state),
        str(run.rng.reward.state), str(run.rng.battle.state)]}

static func offers(state) -> Array:
    var options := []
    if state is BattleState_ViewingVictory:
        if is_instance_valid(state._level_up_screen):
            for upgrade in state._upgrade_options:
                options.append([upgrade.passive_data.id, upgrade.owner.tr_name() + " · " + upgrade.passive_data.tr_name()])
        elif is_instance_valid(state._summon_reward_screen):
            for skill in state._summon_options:
                options.append([skill.id, skill.tr_name()])
        elif is_instance_valid(state._reward_screen):
            var screen = state._reward_screen
            for group in [screen.reward_options_left, screen.reward_options_right]:
                var ids := []
                var names := []
                for spell in group:
                    ids.append(spell.spell_data.id)
                    names.append(spell.spell_data.tr_name())
                options.append(["+".join(ids), " + ".join(names)])
    return options

static func digest(progress_data: Dictionary, options: Array) -> String:
    return JSON.stringify([progress_data, options]).sha256_text()
