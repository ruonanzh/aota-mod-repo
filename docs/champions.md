# Champions, Moves, Upgrades and artwork

[Simplified Chinese guide](../scripts/champions.zh-CN.md) · [Chinese artwork index](../scripts/art-samples.zh-CN.md) · [Original artwork and sources](../reference/art-samples/README.md)

Steam build `27106769`, game version `1.0.11`. The full game has 12 playable champions. Each starts from a job and a configuration that links its combat data, progression, and presentation.
For related content, see the [Scroll catalog](scrolls.md) and the [Zodiac Move catalog](zodiacs.md).

## Find a topic by task

- **Check a champion's content.** See [production counts](#per-champion-production-counts), [Moves](#champion-moves), [Upgrades](#champion-upgrades) and [champion Scrolls](#champion-scrolls).
- **Make portraits and icons.** [Portraits and icons](#portraits-and-icons) lists the fields and crop regions. [Crop shape and transparency](#crop-shape-and-transparency) gives the original pixel measurements.
- **Make battle animations.** Start with [animation for a new champion](#animation-for-a-new-champion), then check [frame counts](#animation-inventory) and [gameplay triggers](#animation-triggers-and-fallbacks).
- **Integrate and test a mod.** See [authoring champion content](#authoring-champion-content), [save and reload](#save-and-reload), and [verification scope](#verification-scope).

## What makes up a champion?

| Component | What belongs to it |
| --- | --- |
| Job | Identity, localized text, role, base health, movement range, base Move, Scroll pool, signature Scroll and signature Zodiac Move. |
| Progression | The champion unlock condition, leader Upgrade, solo Upgrades, partner-specific Upgrades and profile unlock list. |
| Battle presentation | Sprite scene, animations, offsets, shadow, Move effects and sound references. |
| Interface art | Large portrait, cropped face, small champion icon, and icons on the Move, Upgrades and Scrolls. |
| Optional material | The job can store Zodiac reward dialogue. The configuration can reference an opening cutscene. |

See `res://content/champions/GameChampionJob.gd`, `res://src/game_data/GameJob.gd` and `res://content/champions/ChampionConfig.gd`.
Sound slots cover movement, casting, release, passive release, damage, death and revival. A job can reference shared effects or leave a slot empty.
The counts below describe shipped content. A stat edit only needs the affected job field. A new champion can reuse selected existing resources.

## Per-champion production counts

The Move columns separate the base Move from Upgrade replacements. Leader Zodiac Moves belong to the separate Zodiac catalog.
The Scroll columns separate distinct IDs from distinct atlas regions within a champion. Every job pool has five default entries.
Clip counts include all names stored in the scene. Some clips share drawings or have no confirmed caller.

| Champion | Base Moves | Replacement Moves | Upgrades | Scroll IDs | Scroll icon regions | Animation clips |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Acolyte | 1 | 1 | 19 | 6 | 5 | 10 |
| Architect | 1 | 1 | 19 | 9 | 5 | 9 |
| Bastion | 1 | 1 | 19 | 6 | 5 | 13 |
| Bombard | 1 | 1 | 19 | 6 | 5 | 10 |
| Butcher | 1 | 0 | 19 | 6 | 5 | 11 |
| Druid | 1 | 1 | 19 | 6 | 5 | 11 |
| Gladiator | 1 | 1 | 19 | 6 | 5 | 10 |
| Hunter | 1 | 0 | 19 | 6 | 5 | 7 |
| Oracle | 1 | 1 | 19 | 7 | 6 | 9 |
| Sorcerer | 1 | 1 | 19 | 8 | 5 | 10 |
| Templar | 1 | 1 | 19 | 7 | 5 | 9 |
| Tyrant | 1 | 1 | 19 | 8 | 5 | 10 |

Each job uses three portrait or champion icon crops, one distinct base Move icon and 19 Upgrade icon crops.
Each of the ten replacement Moves reuses its base Move icon.
Rush and White Wind share a Scroll icon across two champions. Global art counts deduplicate that cross-champion crop.

An isolated game process instantiated all 12 sprite scenes. Its animation libraries contain **119 named clips and 435 frame entries** in total.
The [animation inventory](#animation-inventory) lists the frames, speed and loop mode for each stored clip.
The [battle sprite table](#battle-sprites) gives sheet dimensions, frame canvases and unique drawings for each champion.

## Playable champions

This inventory covers game version 1.0.11, Steam build 27106769, Godot 4.7.0, and PCK index fingerprint `89f19763c51f619e`.

The build ID comes from `appmanifest_3991790.acf`. The game version comes from the macOS bundle’s `Info.plist`.

The full roster contains 12 champions, with four each in Knight, Mage, and Rogue. The normal team picker groups them by role.

The tutorial selects Tyrant, Sorcerer, and Gladiator when the profile's Regions Liberated count is zero. Their job resources have no unlock achievement.

| Role | Default targets after movement |
| --- | --- |
| Knight (`骑士`) | Tiles adjacent to the destination |
| Mage (`法师`) | Lines away from the destination |
| Rogue (`盗贼`) | Traveled tiles and units displaced along the route |

A Move can override the job role through `role_restriction`. A Move script can also implement its own targeting.

Evidence comes from `res://src/GameData.gd:60` and `res://content/content_config_full.tres`.
See `res://scenes/run_start/TeamBuildingScene.gd:151` for grouping in the team picker.
See `res://src/unit/Skill_Player.gd:35` for default targeting.
The tutorial composition comes from `res://content/world.tres` and `res://src/game_state/GameState_SelectingTeamMembers.gd:12`.

| Role | Champion | Job ID | Base HP | Move range | Profile unlock |
| --- | --- | --- | ---: | ---: | --- |
| Knight | Bastion (`铁壁`) | `BASTION_JOB` | 10 | 3 | Use 10 Scrolls |
| Knight | Bombard (`炮手`) | `BOMBARD_JOB` | 10 | 3 | Trigger 100 Upgrades |
| Knight | Templar (`圣殿骑士`) | `TEMPLAR_JOB` | 10 | 3 | Displace 600 units |
| Knight | Tyrant (`暴君`) | `TYRANT_JOB` | 10 | 3 | Available by default |
| Mage | Acolyte (`侍祭`) | `ACOLYTE_JOB` | 8 | 2 | Take 666 damage |
| Mage | Druid (`德鲁伊`) | `DRUID_JOB` | 8 | 2 | Kill 40 Minions |
| Mage | Oracle (`先知`) | `ORACLE_JOB` | 8 | 2 | Use 100 Zodiac Moves |
| Mage | Sorcerer (`术士`) | `SORCERER_JOB` | 8 | 2 | Available by default |
| Rogue | Architect (`建筑师`) | `ARCHITECT_JOB` | 9 | 4 | Generate 50 Scrolls |
| Rogue | Butcher (`屠户`) | `BUTCHER_JOB` | 9 | 4 | Kill 5 Astrals |
| Rogue | Gladiator (`角斗士`) | `GLADIATOR_JOB` | 9 | 4 | Available by default |
| Rogue | Hunter (`猎手`) | `HUNTER_JOB` | 9 | 4 | Deal 300 overkill damage |

All rows use `res://content/champions/<key>/<key>_job.tres`. The value of `<key>` is the champion's English name in lowercase.

The Knight jobs inherit 10 HP from `res://src/game_data/GameJob.gd:19`. The other jobs store their HP explicitly.

The move range is the job's `move_range` field. See the combat path in `res://src/unit/Skill_Player.gd:29` for the actual range check.

Unlock counts come from each job's embedded `unlock_achievement`. Team selection checks profile metrics at `res://src/game_state/GameState_SelectingTeamMembers.gd:43`.

Simplified Chinese names are from `res://localization/zh.po`.

## Champion Moves

Each champion has one base Move in the job's `skill_data` field. All 12 base resources use `res://content/champions/<key>/<key>_skill.tres`.

Each resource names a `logic_script` for targeting, action order, and effects. Damage amounts can come from templates, the script, or both.

| Champion | Base Move | Base effect before modifiers |
| --- | --- | --- |
| Bastion | Force of Will (`意志之力`) | 2 damage, plus 2 to the targets with the most health. |
| Bombard | Blackpowder Flail (`黑火药连枷`) | 1 damage, plus 1 for each unit adjacent to the target. |
| Templar | Blade Dance (`剑舞`) | 2 damage, plus 3 to displaced targets. |
| Tyrant | Dark Grip (`暗影之握`) | Splits 6 damage among targets. Rounds down and deals at least 1 per target. |
| Acolyte | Pain Split (`痛苦分流`) | 1 damage to champions. Enemies take 3 damage plus 1 per targeted champion. |
| Druid | Bloom (`绽放`) | 1 damage plus 1 per tile of distance to the target. |
| Oracle | Incantation (`吟咒`) | 2 damage, or 3 along a line with one target. Doubles damage if only one line has targets. |
| Sorcerer | Thunder Wave (`雷霆波`) | 2 damage, plus 2 to the nearest target in each direction. |
| Architect | Apportion (`配额`) | 1 damage. The first and last targets take 1 extra per impacted unit. A single target receives the bonus once. |
| Butcher | Carve Up (`碎尸万段`) | Alternates 1 and 5 damage across targets in path order, starting at 1. |
| Gladiator | Momentum Slam (`蓄势猛击`) | Each target takes 1 damage per tile traveled to reach it. |
| Hunter | Frozen Ricochet (`寒冰弹射`) | 1 damage, plus 3 to targets on path corners. |

Move amounts use the serialized templates and their inherited default value of 1. See `res://src/AbilityValueTemplate.gd:7`.

Ten solo Upgrades replace the base Move. Each has `level_min = 5` and uses `ChampionPassive_PrimarySkillReplacement.gd`.

Butcher and Hunter have no `skill_replacement` in the full configuration. Butcher's Abomination and Stygian Shackle still reference its base Move.

| Champion | Replacement Upgrade | Replacement Move | Change |
| --- | --- | --- | --- |
| Bastion | Shieldmaster (`SHIELDMASTER`) | Force of Will+ | Adds 2 damage to all targets if any champion has Protect. |
| Bombard | Optimize (`OPTIMIZE`) | Blackpowder Flail+ | Counts adjacent obstacles as well as adjacent units. |
| Templar | Flametongue (`FLAMETONGUE`) | Blade Dance+ | 3 base damage. Displaced targets take 1 extra per tile traveled. |
| Tyrant | Usurper (`USURPER`) | Dark Grip+ | The split damage pierces. Adds 2 damage to targets with more health than Tyrant. |
| Acolyte | Speaker of the Flame (`SPEAKER_OF_THE_FLAME`) | Pain Split+ | Always includes Acolyte as a target. |
| Druid | Pollination (`POLLINATION`) | Bloom+ | Damages enemies and heals targeted champions. |
| Oracle | Prophecy (`PROPHECY`) | Incantation+ | Swaps the single-target and multi-target damage values. Keeps the one-direction multiplier. |
| Sorcerer | Nimbus (`NIMBUS`) | Thunder Wave+ | The nearest target in each direction takes 2 extra damage per Scroll used this turn. |
| Architect | Enlightenment (`ENLIGHTENMENT`) | Apportion+ | The first and last targets take 2 extra damage per distinct buff on Architect. |
| Gladiator | Calisthenics (`CALISTHENICS`) | Momentum Slam+ | Adds 1 damage per target and increases Gladiator’s speed for each Astral killed. |

Use `skill_replacement` on each named Upgrade to find its replacement resource. The champion Move registry contains 22 champion Moves, including those replacements.

Oracle's Prophecy uses the base `Skill_Oracle.gd` script with different templates. Inspect the resource as well as the script when choosing a template.

The selected leader also starts with a Zodiac Move from `signature_summon_skill`. These resources have their own registry and count.

| Champion | Leader Upgrade | Starting Zodiac Move |
| --- | --- | --- |
| Bastion | Chivalry (`CHIVALRY`) | Blinding Light (`SKILL_BLINDING_LIGHT`) |
| Bombard | Arsenal (`ARSENAL`) | Cluster Bomb (`SKILL_CLUSTER_BOMB`) |
| Templar | Inquisition (`INQUISITION`) | Judgement (`SKILL_JUDGEMENT`) |
| Tyrant | Dominance (`DOMINANCE`) | Siphon (`SKILL_SIPHON`) |
| Acolyte | Shibboleth (`SHIBBOLETH`) | Open the Gate (`SKILL_OPEN_THE_GATE`) |
| Druid | One with Nature (`ONE_WITH_NATURE`) | Plane Shift (`SKILL_PLANE_SHIFT`) |
| Oracle | Future Sight (`FUTURE_SIGHT`) | Time Loop (`SKILL_TIME_LOOP`) |
| Sorcerer | Flow (`FLOW`) | Heaven's Spear (`SKILL_HEAVENS_SPEAR`) |
| Architect | Age of Discovery (`AGE_OF_DISCOVERY`) | Epiphany (`SKILL_EPIPHANY`) |
| Butcher | Abattoir (`ABATTOIR`) | Destiny Chain (`SKILL_DESTINY_CHAIN`) |
| Gladiator | War Cry (`WARCRY`) | Earthshaker (`SKILL_EARTHSHAKER`) |
| Hunter | Longshot (`LONGSHOT`) | Pursuit (`SKILL_PURSUIT`) |

See `res://src/game_state/GameState_SelectingTeamMembers.gd:114` for leader setup. See `res://src/GameData.gd:324` and line 335 for the separate skill registries.

## Champion Upgrades

Each full `ChampionConfig` has 1 leader, 10 solo, and 8 pair Upgrades. The roster has 228 distinct Upgrade IDs.
See [Bastion's original icons](../reference/art-samples/README.md#bastion-reference-set) for a complete set.

The full configuration maps jobs to `res://content/champions/<key>/<key>_config.tres`. The config lists each exact Upgrade resource path.

The chosen leader starts with the leader Upgrade. Run rewards draw from the solo and pair arrays.

Each pair Upgrade belongs to one champion. Its `pair_champion_job` requires the other champion on the team. Each champion has one for every champion in the other two roles.

Reward filters check unlock state, existing Upgrades, prerequisites, Scroll conflicts, and required partners. Level filters can fall back when no matching Upgrade is available.

Find the gates in `res://content/GameChampionPassive.gd` and `res://src/player_data/Player.gd:217`. Find profile progression in the config's `unlocks` resource.

### Solo Upgrade index

| Champion | Solo Upgrades in resource order |
| --- | --- |
| Bastion | Oasis Crystal, Helping Hand, Cover, Barrier Burst, Static Shield, Formation, Titanic Strength, Shield Toss, Shieldmaster, Dawn Mirror |
| Bombard | Heavyweight, Firecrackers, Munitions Cache, Quake Boots, Dynamite, Tinker Tools, Landmines, Optimize, Reverb, Short Fuse |
| Templar | Indignation, Vengeance, Pearlescent Armor, En Garde, Iconoclast, Conquest, Zeal, Brand, Deus Ex Machina, Flametongue |
| Tyrant | Conqueror's Helm, Soul Orb, Pillage, Total War, Shadowcloak, Dark Aura, Perfect Black, Usurper, Quietus, Black Magic |
| Acolyte | Demagogue, Pathos, Last Rites, Fasting, Mausoleum Torch, Congregation, Chant, Ash Key, Speaker of the Flame, Oathbound |
| Druid | Rabbit Foot, Wither, Sparrow Song, Viper Bite, Green Thumb, Fertilizer, Nature's Rebuke, Spring Forth, Pollination, Root of the First |
| Oracle | Dreamcatcher, Thaw, Recall, Singing Bowl, Celestial Beacon, Cold Snap, Aurora, Timeless Totem, Confluence, Prophecy |
| Sorcerer | Esper's Mark, Storm Call, Doublecast, Library Obelisk, Ley Line, Chain Lightning, Flicker, Power Surge, Nimbus, Atmos |
| Architect | Abacus, Polymath, Drafting Kit, Eidetic Memory, Silver Compass, Revision, Kinetics, Windup Gearbox, Bifocals, Enlightenment |
| Butcher | Hunger, Carrion Feeder, Toxic, Unleash, Abomination, Stygian Shackle, Mask of Rage, Gloom, Brain Screws, Onyx |
| Gladiator | Axe Boomerang, Battle Boots, Baton Pass, Adrenaline, Scrappy, Against the Odds, Fist Wraps, Jade Tomahawk, Folk Hero, Calisthenics |
| Hunter | Throwing Daggers, Pack Tactics, Grudge, Break, Sniper, Scavenge, Shatter, Bloodhound, Scrimshaw, Windwolf |

### Pair Upgrade index

Each entry gives the Upgrade name followed by its required partner in parentheses.

| Champion | Pair Upgrades |
| --- | --- |
| Bastion | Battlefield Memorial (Acolyte), Runic Hammer (Architect), Dispel (Butcher), Meditation (Druid) |
| Bastion | Mithril Mail (Gladiator), Crumple (Hunter), Night Watch (Oracle), Rune of Resonance (Sorcerer) |
| Bombard | Self-Destruct (Acolyte), Firestarter (Architect), Recycle (Butcher), Volcanics (Druid) |
| Bombard | Wrecking Ball (Gladiator), Tracer (Hunter), Sabotage (Oracle), Impact Crater (Sorcerer) |
| Templar | Sainthood (Acolyte), Censor (Architect), Sadism (Butcher), Dance of Death (Druid) |
| Templar | Frenzy (Gladiator), Ruby Vintage (Hunter), Gleam (Oracle), Spellblade (Sorcerer) |
| Tyrant | Blasphemy (Acolyte), Siege Wagon (Architect), Warhorn (Butcher), Salted Earth (Druid) |
| Tyrant | Noxsteel Plate (Gladiator), Warlord Banner (Hunter), Ancient Conduit (Oracle), Tax (Sorcerer) |
| Acolyte | Necronomicon (Architect), Silver Tongue (Bastion), Pyrokinesis (Bombard), Offering (Butcher) |
| Acolyte | Canonize (Gladiator), Cortege (Hunter), Immolate (Templar), Servitude (Tyrant) |
| Druid | Butterfly Wing (Architect), Cornucopia (Bastion), Reforestation (Bombard), Dryad (Butcher) |
| Druid | Pest Control (Gladiator), Toad Skin (Hunter), Porcupine Quill (Templar), Black Rose (Tyrant) |
| Oracle | Astronomy (Architect), Ice Witch (Bastion), Avalanche (Bombard), Impale (Butcher) |
| Oracle | Gale (Gladiator), Overwatch (Hunter), Icicles (Templar), Consultation (Tyrant) |
| Sorcerer | Forgotten Cipher (Architect), Static Discharge (Bastion), Sandstorm (Bombard), Absorb Elements (Butcher) |
| Sorcerer | Float (Gladiator), Blizzard (Hunter), Schism (Templar), Counterspell (Tyrant) |
| Architect | Apotropaic Ward (Acolyte), Diplomacy (Bastion), Traveler's Log (Bombard), Medkit (Druid) |
| Architect | Spherecraft (Oracle), Weathervane (Sorcerer), Skepticism (Templar), Realm Map (Tyrant) |
| Butcher | Exorcise (Acolyte), Claustrophobia (Bastion), Volatile (Bombard), Scarecrow (Druid) |
| Butcher | Puppet (Oracle), Disruptor (Sorcerer), Nocturnal (Templar), Vampirism (Tyrant) |
| Gladiator | Relentless (Acolyte), Dodge (Bastion), One Two Punch (Bombard), Berserker Root (Druid) |
| Gladiator | Constitution (Oracle), Shockwave (Sorcerer), Counter (Templar), Acrobatics (Tyrant) |
| Hunter | Superstition (Acolyte), Bait (Bastion), Camouflage (Bombard), Snare (Druid) |
| Hunter | Nomad (Oracle), Volley (Sorcerer), Bounty (Templar), Obsidian (Tyrant) |

## Champion Scrolls

The 12 `spell_pool` arrays reference 81 distinct Scroll resources. Each has five default pool entries, for a total of 60 across the roster.

Every default pool has two power 1 entries, two power 3 entries, and one power 5 entry. The other 21 entries set `excluded_from_pool_by_default`.

Once the profile records a biome win, each selected champion starts with `spell_pool[0]`. When a pool is empty, team setup falls back to `signature_spell`.

Five jobs set `signature_spell`. Gladiator, Druid, and Butcher start with a different Scroll from that field in this build.

The run's combined reward pool draws from selected champions. It adds common Scrolls when a full team has joined outside the tutorial.

| Champion | Power 1, starting entry first | Power 3 | Power 5 | Excluded by default | `signature_spell` |
| --- | --- | --- | --- | --- | --- |
| Bastion | Guard, Calm | Inspire, Heroize | Aegis | Guard+ | Guard |
| Bombard | Detonate, Smokescreen | Demolish, Salvo | Eruption | Detonate+ | None |
| Templar | Intimidate, Lunge | Enflame, Smite | Inferno | Intimidate+, Inner Fire | None |
| Tyrant | Repulse, Quell | Call to Arms, Miasma | Eclipse | Repulse+, Distortion, Raze | None |
| Acolyte | Penance, Evoke | Psychic Whip, Communion | Reckoning | Evoke+ | None |
| Druid | Purify, Regenerate | Equinox, Proliferate | Panacea | Regenerate+ | Regenerate |
| Oracle | Chill, Count Fates | Foresight, Reflection | Crystallize | Freeze, White Wind | None |
| Sorcerer | Lightning Bolt, Double Shock | Lightning Blast, Barrage | Incinerate | Lightning Bolt+, Lightning Blast+, Chaos Bolt | Lightning Bolt |
| Architect | Aggregate, Second Draft | Square, Cube | Eureka | Aggregate+, Square+, Cube+, Final Draft | None |
| Butcher | Consume, Shadow Wave | Terrify, Insanity | Soul Cleave | Consume+ | Rush |
| Gladiator | Rush, Earthquake | Applause, Fissure | Whirlwind | Earth Spike | Earthquake |
| Hunter | Aim, Sneak | Shelter, Trap | Deadeye | Hunt | None |

Count Scrolls by `GameSpell` type and ID. The Templar directory also contains `lunge_modifier.tres`, a modifier named Lunge.

Butcher's `signature_spell` points to Gladiator's Rush. The Butcher job's pool starts with Consume, so its provided starting Scroll is Consume.

Upgrades can add or remove Scrolls from the reward pool. They can replace Scrolls already held in inventory.

For example, Storm Call replaces Lightning Bolt and Lightning Blast with their upgraded resources. Hunter's Sniper grants Hunt through its own event script.

See `res://src/game_state/GameState_SelectingTeamMembers.gd:106` for starting Scrolls. See `res://src/player_data/Player.gd:153` for reward filtering.

See `res://src/player_data/PlayerInventory.gd:63` for changes to the draw pool, and line 95 for changes to held Scrolls.

## Authoring champion content

| Change | Resource and code entry |
| --- | --- |
| Edit base HP or movement range | Set `base_max_health` for HP. Set `move_range` for movement range in tiles. |
| Add or edit a Move | Set `skill_data` to a `GameSkill`. Set up its role, logic script, effect templates, descriptions, icon, and effects. |
| Add a replacement Move | Use a `GameChampionPassive` with `skill_replacement`. Check both acquisition and battle reconstruction. |
| Add a leader Upgrade | Set `leader_upgrade` in the champion config. Use the leader selection flow to exercise it. |
| Add a solo or pair Upgrade | Update the matching config array. For a pair, set `pair_champion_job` and verify its presence filter. |
| Add a starting Scroll | Put the `GameSpell` at index 0 of the job's `spell_pool`. |
| Add a reward or upgrade-only Scroll | Set the Scroll power and eligibility. Use an Upgrade's pool fields or logic for conditional acquisition. |
| Add profile progression | Use `unlock_achievement` and the config's `unlocks` list. Verify both locked and unlocked paths. |
| Add a champion | Register the job, attach its config, and make it reachable in the team picker. Verify the codex entry separately. |

The inherited `GameAbility` fields cover damage, healing, modifiers, resource changes, linked content and audiovisual effects. Inspect `res://src/game_data/GameAbility.gd` before choosing an implementation.

The factory instantiates `logic_script` from resource data. When it creates a champion, the factory uses the job's Move and adds equipped Zodiac Moves and Upgrades.

See `res://src/context/UnitFactory.gd:19` for champion creation and lines 68, 102, and 129 for the ability factories.

Duplicate shared arrays and nested resources before editing them for one champion. The [Arena Warden example](../reference/arena_warden/) copies its job, Move, Scroll pool, and a nested modifier template.

The job's role determines its column in the team picker. The team picker and codex each require a reachable button for new content.

See `res://scenes/run_start/RoleSelectionColumn.gd:37` and `res://ui/codex/ChampionCodex.gd:73` for those separate paths.

### Save and reload

Give each persistent resource a stable, unique ID. The game resolves saved entries by ID against the resource registries.

Set `forced_id` when a new runtime resource needs its own persistent identity. When `forced_id` is empty, the data class derives the ID from the resource filename and class prefix.

Register each resource before the initial save read at `res://src/game_state/GameState_MainMenu.gd:23`. Put it in its reward or selection list as part of the corresponding content setup.

`RootScene._ready()` rebuilds the Scroll registry before adding `GameController`. The Arena Warden example registers when that controller is added.

If the Upgrade registry is already populated, update it directly and update the active champion config. They serve save lookup and reward selection, respectively.

See `res://RootScene.gd:43`, `res://src/GameData.gd:9`, and `res://src/GameData.gd:352`. See [Observed discrepancies](traps.md) for recorded reload failures.

Source paths for save lookups are under `res://src/player_data/`.

| Resource | Save lookup |
| --- | --- |
| Champion | `PlayerTeamMember.gd:64` calls `GameData.get_all_champion_jobs()`. |
| Move usage | `PlayerTeamMember.gd:92` calls `GameData.get_all_champion_skills()`. |
| Equipped Zodiac Move | `PlayerTeamMember.gd:75` calls `GameData.get_all_summon_skills()`. |
| Held Scroll | `PlayerSpell.gd:21` calls `GameData.get_all_spells()`. |
| Upgrade | `PlayerTeamMemberUpgrade.gd:21` calls `GameData.get_all_champion_passives()`. |

See `res://src/player_data/PlayerDataResource.gd:10` for ID serialization. See `res://src/game_data/GameDataResource.gd:34` for name translation when `forced_id` is set.

### Verification

Use the repository's validation tool and [headless game runner](../tools/headless-test/README.md). Test regular selection, battle entry, and the changed ability or reward.

Check a boundary case for targeting, stat values, or eligibility. For persisted content, reload the same run in a fresh process.

An isolated macOS game process confirmed the job, Move, Upgrade, Scroll and Zodiac registry totals for this build.

## Portraits and icons

For a full visual redesign, budget one large portrait, two champion icon regions, one Move icon and 19 Upgrade icons.
The 48 px face can reuse a crop of the portrait. Add five distinct Scroll icon regions for most champions, or six for Oracle.
Art for the leader's Zodiac Move belongs to its Zodiac. Shared shadows, interface frames and effect sheets can be reused.

Each champion job uses three crops and each base Move uses one crop.
Read the job and Move at `res://content/champions/<id>/<id>_job.tres` and `res://content/champions/<id>/<id>_skill.tres`.

| Asset | Source texture | Texture size | Crop size and field |
| --- | --- | --- | --- |
| Large portrait | `res://content/champions/large_champion_portraits.png` | 1032 × 424 | 172 × 212, job `portrait_large` |
| Face icon | Same large portrait texture | 1032 × 424 | 48 × 48, job `icon_48x48` |
| Small champion icon | `res://content/champions/champion_icons_16px.png` | 96 × 32 | 16 × 16, job `icon_16x16` |
| Move icon | `res://assets/icons/skill_button_icons.png` | 576 × 760 | 48 × 48, Move `icon_48x48` |
| Upgrade icon | `res://content/champions/champion_upgrade_icons.png` | 480 × 480 | 24 × 24, passive `icon_16x16` |

The following coordinates give each crop's top-left pixel. All Move icon crops are on row `y=0`.
All jobs have an empty `icon_12x12` field.
The base Moves have empty `icon_16x16` and `icon_12x12` fields.

| Champion ID | Role | Base Move | Portrait x, y | Face x, y | Small icon x, y | Move icon x |
| --- | --- | --- | --- | --- | --- | --- |
| Acolyte `侍祭` (`acolyte`) | Mage | Pain Split `痛苦分流` | 172, 212 | 242, 236 | 32, 16 | 336 |
| Architect `建筑师` (`architect`) | Rogue | Apportion `配额` | 688, 212 | 762, 235 | 80, 16 | 240 |
| Bastion `铁壁` (`bastion`) | Knight | Force of Will `意志之力` | 516, 0 | 558, 6 | 16, 0 | 0 |
| Bombard `炮手` (`bombard`) | Knight | Blackpowder Flail `黑火药连枷` | 516, 212 | 588, 245 | 16, 16 | 432 |
| Butcher `屠户` (`butcher`) | Rogue | Carve Up `碎尸万段` | 344, 0 | 408, 76 | 80, 0 | 384 |
| Druid `德鲁伊` (`druid`) | Mage | Bloom `绽放` | 860, 0 | 907, 27 | 48, 0 | 288 |
| Gladiator `角斗士` (`gladiator`) | Rogue | Momentum Slam `蓄势猛击` | 0, 0 | 54, 66 | 64, 0 | 480 |
| Hunter `猎手` (`hunter`) | Rogue | Frozen Ricochet `寒冰弹射` | 344, 212 | 387, 215 | 64, 16 | 528 |
| Oracle `先知` (`oracle`) | Mage | Incantation `吟咒` | 860, 212 | 941, 269 | 48, 16 | 96 |
| Sorcerer `术士` (`sorcerer`) | Mage | Thunder Wave `雷霆波` | 172, 0 | 221, 10 | 32, 0 | 192 |
| Templar `圣殿骑士` (`templar`) | Knight | Blade Dance `剑舞` | 0, 212 | 62, 225 | 0, 16 | 144 |
| Tyrant `暴君` (`tyrant`) | Knight | Dark Grip `暗影之握` | 688, 0 | 756, 0 | 0, 0 | 48 |

The three role groups each contain four champions.
The 12 portraits fill six columns and two rows. The face crops reuse those portraits.
The older `champion_portraits.png` atlas measures 288 × 288.
Role resources and some scene defaults reference it. The 12 job portraits and face crops use the large atlas.
The `skill_icons_80px.png` texture exists at 240 × 80. The 12 base Moves reference the 48 × 48 button crops above.

### Crop shape and transparency

The table describes source pixels. An edge touches art when at least one pixel on that edge has alpha above zero.
A fully clear edge has alpha zero across its length.

| Art | Measured silhouette | Transparent pixels per crop | Edge and corner behavior |
| --- | --- | --- | --- |
| Large portrait | 12 irregular cutouts on rectangular canvases | 6,813–18,672 | Every portrait reaches the bottom edge. Of these, 4 reach all four edges. |
| 48 × 48 face | 11 irregular cutouts and 1 opaque square for Oracle | 0–597 | Of the face crops, 11 touch all four edges. Bastion’s right edge is fully transparent. |
| 16 × 16 champion icon | 12 irregular cutouts | 15–49 | Every icon touches all four edges and has at least one transparent corner. |
| 48 × 48 Move icon | 12 irregular cutouts on square canvases | 376–949 | Architect and Oracle have transparent margins on all four sides. |
| 24 × 24 Upgrade icon | 228 completely opaque squares | 0 | All pixels, including every edge and corner, are opaque. |

Each base Move mask is asymmetric across both axes of its visible bounds. These masks form irregular silhouettes.
Five Move icons reach all four edges. Four reach three edges, Druid reaches two, and Architect and Oracle reach none.
Bastion, Hunter, and Tyrant large portraits also have partially transparent pixels.
The face, champion icon, and Move icon crops use only alpha values 0 and 255.

### Icons per champion

Every champion owns 22 distinct icon crops across its job, base Move, and Upgrade entries.
Each champion has two job icons, one base Move icon, and 19 Upgrade icons.
The 19 Upgrade crops come from one leader, ten solo, and eight pair entries.
Each champion also has one large portrait crop.
The 228 Upgrade entries use 228 distinct crops globally.
Their `icon_16x16` fields point to 24 × 24 source crops.
The counts cover the job, base Move, replacement Moves, and Upgrade configuration.
The [Scroll catalog](scrolls.md) and [Zodiac catalog](zodiacs.md) give the artwork attached to those resources.

The team picker reads the face icon at `res://scenes/run_start/ChampionSelectButton.gd:9`.
The codex uses the Move icon and an animated job sprite at `res://ui/codex/ChampionCodexPage.gd:142`.
The battle action button reads the Move icon at `res://ui/action_panel/detail_hud/UnitDetailHud.gd:154`.
The Upgrade reward button reads the job's face and the passive's icon at `res://ui/camp/ChampionUpgradeButton.gd:10`.
Unlock screens, Zodiac reward screens, history panels, and dialogue use `portrait_large`.
Their assignments are in `ChampionUnlockOverlay.gd:61`, `SummonRewardScreen.gd:100`, `ChampionHistoryPanel.gd:20`, and `DialogSequenceOverlay.gd:61`.

See the [artwork sample index](../reference/art-samples/README.md) for visual examples.

## Battle sprites

Each job's `sprite_prefab` points to `res://content/champions/<id>/<id>_sprite.tscn`.
Each scene has one `AnimatedSprite2D` root with `res://src/unit_animation/UnitSprite.gd` and one `SpriteFrames` resource.
Scene frames are `AtlasTexture` crops of the corresponding texture below.
Every referenced crop contains both transparent and opaque pixels. The battle sheets use alpha values 0 and 255.

Each pixel-art frame retains the full crop canvas. The visible width and height can change between frames.
The width and height ranges below measure the rectangle that contains every opaque pixel in each frame.
Frame entries count repeated uses. Unique art counts distinct crops and checks their pixels after clearing invisible RGB values.

| Champion | Texture in champion directory | Sheet size | Crop size | Opaque width × height range | Frame entries | Unique art |
| --- | --- | --- | --- | --- | --- | --- |
| Acolyte | `acolyte_forward_sheet.png` | 2448 × 64 | 72 × 64 | 16–46 × 20–39 | 36 | 34 |
| Architect | `architect_sheet.png` | 4512 × 96 | 96 × 96 | 28–66 × 27–90 | 49 | 46 |
| Bastion | `bastion_forward_sheet.png` | 1232 × 48 | 56 × 48 | 24–44 × 26–35 | 26 | 21 |
| Bombard | `bombard_forward_sheet.png` | 3072 × 96 | 96 × 96 | 27–76 × 25–66 | 55 | 32 |
| Butcher | `butcher_sheet.png` | 2016 × 416 | 96 × 104 | 26–90 × 20–76 | 47 | 33 |
| Druid | `druid_sheet.png` | 2072 × 56 | 56 × 56 | 21–40 × 21–54 | 39 | 37 |
| Gladiator | `gladiator_sheet.png` | 2320 × 56 | 80 × 56 | 23–38 × 26–36 | 22 | 21 |
| Hunter | `hunter_sheet.png` | 2592 × 64 | 96 × 64 | 25–63 × 27–47 | 28 | 26 |
| Oracle | `oracle_sheet.png` | 1296 × 80 | 48 × 80 | 25–42 × 25–77 | 29 | 27 |
| Sorcerer | `sorcerer_forward_sheet.png` | 1344 × 48 | 48 × 48 | 13–33 × 20–35 | 31 | 26 |
| Templar | `templar_sheet.png` | 3720 × 100 | 120 × 100 | 21–65 × 27–64 | 31 | 29 |
| Tyrant | `tyrant_forward_sheet.png` | 1152 × 256 | 72 × 64 | 30–46 × 28–46 | 42 | 32 |

All scenes store `is_single_sided = true` and `single_sided_direction = FORWARD_LEFT`.
The runtime uses `_forward` for all directions. It mirrors right-facing views and reverses the X offset.
See `res://src/unit_animation/UnitSprite.gd:93` and `res://src/Game.gd:89`.

The sprite `offset` positions the frame canvas. Visual center and top offsets give other systems attachment points.
The battle factory attaches the job's shadow as a separate sprite behind the character.
Both shadow textures measure 32 × 16. Each job's `palette` is empty.
See `res://src/context/UnitFactory.gd:154` and the job and scene resources above.

| Champion | Sprite offset x, y | Visual center x, y | Visual top x, y | Release frame index | Shadow |
| --- | --- | --- | --- | --- | --- |
| Acolyte | 0, -13 | 0, -14 | 0, -29 | 4 | small |
| Architect | 0, -32 | 0, -11 | 0, -26 | 3 | small |
| Bastion | 0, -12 | 0, -10 | 0, -28 | 1 | big |
| Bombard | 0, -26 | 0, -13 | 0, -24 | 2 | small |
| Butcher | 0, -20 | 0, -13 | 0, -30 | 1 | big |
| Druid | 1, -22 | 0, -11 | 0, -26 | 0 | small |
| Gladiator | 2, -10 | 0, -13 | 0, -28 | 1 | small |
| Hunter | 0, -6 | 0, -12 | 0, -27 | 1 | small |
| Oracle | 1, -32 | 0, -10 | 0, -25 | 3 | big |
| Sorcerer | 1, -9 | 0, -12 | 0, -28 | 1 | small |
| Templar | 0, -11 | 0, -11 | 0, -25 | 1 | small |
| Tyrant | 2, -15 | 0, -13 | 0, -27 | 1 | big |

Visual coordinates round exported floating-point values near zero to zero.
The default release frame index is 1. Godot counts frames from zero.
Normal and passive releases clamp that index to the last frame in the clip.
See `UnitSprite.gd:12`, `UnitAnimationState_Releasing.gd:7`, and `UnitAnimationState_PassiveReleasing.gd:9` in `res://src/unit_animation/`.

### Animation for a new champion

All 12 original champions have seven base clips. They use `idle_forward` at rest, `dash_forward` during movement and `cast_forward` while the player selects a target.
They use `release_forward` to act, `damage_forward` when hurt, `mitigate_forward` when mitigating damage and `dead_forward` for the fallen pose.
Choose a champion with a similar release rhythm. Start with its frame canvas, foot position, frame durations and loop settings. Adjust them to suit the new action.

Hunter uses exactly these seven clips. Idle has 4 frames, casting has 6 and release has 14. The other four clips have 1 frame each.
Casting can loop while the player holds targeting open. Release plays once after confirmation.
The zero-based `release_register_frame` aligns the release signal with the visible action. The Move logic determines when damage resolves.

For each additional clip, identify the event or script that plays it.
Test holding a target, canceling, releasing after movement and changing direction. Watch pose transitions, mirroring and the release frame.
The tables below give counts for each champion. [Animation triggers and fallbacks](#animation-triggers-and-fallbacks) identifies confirmed triggers and clips whose use remains unconfirmed.

## Animation inventory

Append `_forward` to each listed clip name.
Each cell gives the stored frame entry count, the stored frames per second, and the playback mode.
`L` means looping. `O` means one shot. A dash means the scene has no clip with that name.
Frame weights can differ within a clip. At playback speed 1, nominal duration is the sum of frame weights divided by frames per second.

| Champion | `idle` | `dash` | `damage` | `mitigate` | `dead` | `cast` | `release` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Acolyte | `8/60/L` | `1/1/L` | `1/1/L` | `1/1/L` | `1/5/L` | `8/60/L` | `13/60/O` |
| Architect | `4/60/L` | `1/1/L` | `1/1/L` | `1/1/L` | `1/5/L` | `14/60/L` | `21/60/O` |
| Bastion | `4/60/L` | `1/1/L` | `1/1/L` | `1/1/L` | `1/5/L` | `4/60/L` | `6/60/O` |
| Bombard | `6/60/L` | `1/1/L` | `1/60/L` | `1/1/L` | `1/60/O` | `8/60/L` | `14/60/O` |
| Butcher | `4/60/L` | `2/60/L` | `1/1/L` | `1/1/L` | `1/5/L` | `4/10/L` | `19/10/O` |
| Druid | `4/60/L` | `1/1/L` | `1/1/L` | `1/1/L` | `1/5/L` | `14/60/L` | `13/60/O` |
| Gladiator | `6/60/L` | `1/1/L` | `1/1/L` | `1/1/L` | `1/1/L` | `4/60/L` | `5/60/O` |
| Hunter | `4/60/L` | `1/1/L` | `1/1/L` | `1/1/L` | `1/1/L` | `6/60/L` | `14/60/O` |
| Oracle | `4/60/L` | `1/1/L` | `1/1/L` | `1/5/L` | `1/1/L` | `8/60/L` | `11/60/O` |
| Sorcerer | `6/60/L` | `1/1/L` | `1/5/O` | `1/5/L` | `1/1/L` | `6/10/L` | `12/60/O` |
| Templar | `4/60/L` | `1/1/L` | `1/1/L` | `1/1/L` | `1/5/L` | `6/60/L` | `15/60/O` |
| Tyrant | `4/60/L` | `1/60/O` | `1/1/L` | `1/1/L` | `1/5/L` | `18/5/L` | `13/60/O` |

| Champion | `caststart` | `castcancel` | `castcomplete` | `victory` |
| --- | --- | --- | --- | --- |
| Acolyte | `1/60/O` | `1/60/O` | `1/60/O` | — |
| Architect | `3/60/O` | `3/60/O` | — | — |
| Bastion | `2/60/O` | `1/10/O` | — | `1/1/L` |
| Bombard | — | — | — | — |
| Butcher | — | — | — | `1/1/L` |
| Druid | `1/10/O` | `1/10/O` | — | `1/1/L` |
| Gladiator | `1/10/O` | `1/10/O` | — | `1/1/L` |
| Hunter | — | — | — | — |
| Oracle | `1/10/O` | `1/10/O` | — | — |
| Sorcerer | `1/4/O` | `1/10/O` | — | `1/1/L` |
| Templar | `1/10/O` | `1/10/O` | — | — |
| Tyrant | `1/5/O` | `1/5/O` | — | `1/1/L` |

| Champion | Additional stored clips |
| --- | --- |
| Bastion | `aim` `1/1/L`, `aimcancel` `1/10/O`, `aimstart` `2/60/O` |
| Bombard | `passiverelease` `4/60/O`, `release1` `14/60/O`, `release2` `5/60/O` |
| Butcher | `cast_cancel` `1/10/O`, `cast_start` `1/10/O`, `complete` `12/10/O` |
| Druid | `react` `1/1/L` |

The following entries show distinct art and nominal duration in seconds for each main clip.
Some release clips reuse a crop. Tyrant's 18 cast entries use ten crops.

| Champion | Idle art / period | Cast art / period | Release art / duration |
| --- | --- | --- | --- |
| Acolyte | 8 / 1.60 s | 8 / 0.80 s | 12 / 1.50 s |
| Architect | 4 / 1.20 s | 14 / 2.10 s | 21 / 1.70 s |
| Bastion | 4 / 1.20 s | 4 / 0.80 s | 6 / 0.75 s |
| Bombard | 6 / 1.00 s | 8 / 0.80 s | 14 / 1.45 s |
| Butcher | 4 / 1.20 s | 4 / 0.40 s | 18 / 2.30 s |
| Druid | 4 / 1.20 s | 14 / 2.30 s | 13 / 1.55 s |
| Gladiator | 6 / 1.00 s | 4 / 0.80 s | 5 / 1.05 s |
| Hunter | 4 / 1.20 s | 6 / 0.60 s | 12 / 1.10 s |
| Oracle | 4 / 1.20 s | 8 / 1.20 s | 11 / 1.05 s |
| Sorcerer | 6 / 1.20 s | 6 / 0.60 s | 8 / 0.90 s |
| Templar | 4 / 1.20 s | 6 / 1.20 s | 15 / 1.05 s |
| Tyrant | 4 / 1.20 s | 10 / 3.60 s | 13 / 1.65 s |

## Animation triggers and fallbacks

The evidence column gives the runtime script or the scope of the reference search.
File names beginning with `UnitAnimationState` are in `res://src/unit_animation/`.

| Clip | Use or verification state | Evidence |
| --- | --- | --- |
| `idle` | The default standing animation. The state machine starts here and the sprite falls back to it when a continuing animation is missing. | `UnitAnimationStateMachine.gd:26`, `UnitAnimationState_Idling.gd:16`, `UnitSprite.gd:57` |
| `dash` | Movement pose during shift movement and unforced teleports. | `res://src/command/Command_MoveShift.gd:50`, `res://src/command/Command_MoveTeleport.gd:42` |
| `damage` | Hit pose for damage and debuffs. The shift and death states also request it. | `UnitAnimationState_TakingDamage.gd:11`, `UnitAnimationState_TakingDebuff.gd:11`, `UnitAnimationState_ReactingToShift.gd:10`, `UnitAnimationState_Dying.gd:18` |
| `mitigate` | Mitigation pose. The mitigation state requests it when available and shakes the sprite with a tween. | `UnitAnimationStateMachine.gd:197`, `UnitAnimationState_MitigatingDamage.gd:8` |
| `dead` | Fallen pose after the death reaction, or immediately if the reaction is suppressed. The run result also uses it after a defeat. | `UnitAnimationState_Dying.gd:13`, `res://ui/run_end_screen/ChampionRunResultBox.gd:24` |
| `cast` | Continuing targeting pose after cast start. The leader passive path can request it. The run result uses it after a victory. | `UnitAnimationState_Casting.gd:18`, `res://src/unit/ChampionPassive.gd:66`, `res://ui/run_end_screen/ChampionRunResultBox.gd:22` |
| `caststart` | Optional one-shot played when targeting begins. | `UnitAnimationState_Casting.gd:19` |
| `castcancel` | Optional one-shot before returning to idle on cancel. | `UnitAnimationState_CastCanceling.gd:3` |
| `castcomplete` | Optional one-shot before executing the selected skill. Only Acolyte supplies this exact name. | `res://src/battle_state/BattleState_PlayerSkillExecuting.gd:28` |
| `release` | Default execution one-shot. The release state emits its register signal at the configured frame. This also serves as the default passive release. | `UnitAnimationState_Releasing.gd:3`, `UnitAnimationState_PassiveReleasing.gd:3` |
| `passiverelease` | Bombard's custom passive execution one-shot. | `UnitAnimationState_PassiveReleasing.gd:3`, Bombard sprite scene |
| `react` | Druid's custom leader passive reaction pose. | `res://src/unit/ChampionPassive.gd:66`, Druid sprite scene |
| `victory` | Stored in 6 scenes. Sorcerer selects it in the saved scene. Victory playback in game remains unconfirmed. | Sprite scenes and `res://ui/run_end_screen/ChampionRunResultBox.gd:22` |
| `aim` | Bastion pose. Gameplay use unconfirmed. | Bastion sprite scene. Pack scripts have no direct name match. |
| `aimstart` | Bastion alias with the same frames and timing as cast start. Gameplay use unconfirmed. | Bastion sprite scene. Pack scripts have no direct name match. |
| `aimcancel` | Bastion alias with the same frames and timing as cast cancel. Gameplay use unconfirmed. | Bastion sprite scene. Pack scripts have no direct name match. |
| `release1` | Bombard alternate release. Gameplay use unconfirmed. | Bombard sprite scene. The Move script requests the default release through the state machine. |
| `release2` | Bombard alternate release. Gameplay use unconfirmed. | Bombard sprite scene. The similarly named sound has a separate reference. |
| `cast_start` | Butcher clip. The standard cast start request skips this name. Other calls remain unconfirmed. | Butcher sprite scene and `res://src/Game.gd:169` |
| `cast_cancel` | Butcher clip. The standard cast cancel request skips this name. Other calls remain unconfirmed. | Butcher sprite scene and `res://src/Game.gd:171` |
| `complete` | Butcher clip. The standard cast completion request skips this name. Other calls remain unconfirmed. | Butcher sprite scene and `res://src/Game.gd:172` |

The animation state machine enters idle at initialization.
Casting requests `caststart` as a one-shot and sets `cast` as the continuing animation.
Canceling requests `castcancel` and returns to idle.
Missing one-shots are skipped. Missing continuing animations fall back to `idle`.
The one-shot method also skips clips marked as looping.
See `UnitAnimationStateMachine.gd:26`, `UnitAnimationState_Casting.gd:18`, `UnitAnimationState_CastCanceling.gd:3`, and `UnitSprite.gd:57` in `res://src/unit_animation/`.

Acolyte has the only `castcomplete` clip. The game requests it before executing a selected skill.
See `res://src/battle_state/BattleState_PlayerSkillExecuting.gd:28` and `res://src/unit/Unit.gd:244`.
The standard constants spell `caststart`, `castcancel`, and `castcomplete` without internal underscores.
Butcher's `cast_start`, `cast_cancel`, and `complete` are stored under different names. The standard requests therefore skip them.
Bombard and Hunter supply no cast start, cancel, or completion clip.

Bombard sets `has_custom_passive_release`. The passive release state then requests `passiverelease`.
Druid sets `use_react_for_passive_triggers`. The leader passive path requests `react` in place of the cast pose.
Druid's react, cast start, and cast cancel reuse the same crop.
See `res://src/unit_animation/UnitAnimationState_PassiveReleasing.gd:3` and `res://src/unit/ChampionPassive.gd:66`.

Movement commands request `dash` for movement and may use `damage` for forced teleport.
See `res://src/command/Command_MoveShift.gd:50` and `res://src/command/Command_MoveTeleport.gd:42`.
The damage, debuff, and shift states can shake the sprite with a tween. A one-frame pose can move on screen.
Death normally begins in the damage pose, then switches to dead when that pose exists.
See `UnitAnimationState_TakingDamage.gd:9`, `UnitAnimationState_TakingDebuff.gd:9`, `UnitAnimationState_ReactingToShift.gd:8`, and `UnitAnimationState_Dying.gd:13` in `res://src/unit_animation/`.

The run result uses the cast pose after a victory and the dead pose after a defeat.
See `res://ui/run_end_screen/ChampionRunResultBox.gd:16`.
The pack contains the stored victory poses listed above and a 576 × 68 `champion_victory_sheet.png`.
The run result uses the job sprite. Pack searches found no use of the separate victory sheet.
Bastion's aim start and cancel exactly duplicate its cast start and cancel. The named aim clips have no direct script match.
Bombard's Move logic requests the standard release state at `res://content/champions/bombard/Skill_Bombard.gd:17`.
Its numbered release clips have no direct script match.

## Move effects

The following values come from the base Move resources. They are separate from the actor's `SpriteFrames`.
Paths start at `res://assets/sfx/` unless the cell gives an absolute resource path.

| Champion | `primary_sfx` | `secondary_sfx` |
| --- | --- | --- |
| Acolyte | `dagger/acolyte_dagger_primary.tres` | `dagger/acolyte_dagger_secondary.tres` |
| Architect | `measure/measure_sfx.tres` | `cage/cage_sfx.tres` |
| Bastion | `magnet/magnet.tres` | Empty |
| Bombard | `res://content/champions/bombard/sfx/flail_impact.tres` | `explosion/explosion_sfx.tres` |
| Butcher | `slash/slash_small_butcher.tres` | `slash/slash_large_butcher.tres` |
| Druid | `vines/vines_thick.tres` | Empty |
| Gladiator | `earth_impact/earth_impact.tres` | Empty |
| Hunter | `ice_arrow/ice_arrow.tres` | `ice_arrow/ice_arrow_extra.tres` |
| Oracle | `ice_ball/ice_ball_big_sfx.tres` | `ice_ball/ice_ball_small_sfx.tres` |
| Sorcerer | `lightning/fat_lightning_bolt.tres` | `lightning/thin_lightning_bolt.tres` |
| Templar | `cursive_slash/cursive_slash_sfx.tres` | Empty |
| Tyrant | `grip/grip.tres` | Empty |

### Replacement Moves

Ten Upgrades populate `skill_replacement`. The replacement uses the existing champion actor.
All ten replacement Moves reuse their base Move's exact icon crop. They add no icon crops to the per-champion count.
Eight keep both stored effects. Oracle swaps its two effects. Tyrant adds a drain effect.
See `res://content/champions/ChampionPassive_PrimarySkillReplacement.gd:3` and each Upgrade resource.
Each path follows `res://content/champions/<id>/upgrades/<upgrade>/<id>_skill_<upgrade>.tres`.

| Champion | Upgrade directory | Replacement Move | Stored effect difference |
| --- | --- | --- | --- |
| Acolyte | `speaker_of_the_flame` | Pain Split+ | Same |
| Architect | `enlightenment` | Apportion+ | Same |
| Bastion | `shieldmaster` | Force of Will+ | Same |
| Bombard | `optimize` | Blackpowder Flail+ | Same |
| Druid | `pollination` | Bloom+ | Same |
| Gladiator | `calisthenics` | Momentum Slam+ | Same |
| Oracle | `prophecy` | Incantation+ | Primary becomes the small ice ball. Secondary becomes the big ice ball. |
| Sorcerer | `nimbus` | Thunder Wave+ | Same |
| Templar | `flametongue` | Blade Dance+ | Same |
| Tyrant | `usurper` | Dark Grip+ | Secondary becomes `res://assets/sfx/drain/drain_black.tres`. |

Butcher and Hunter have no `skill_replacement` entries in their stock Upgrade resources.

## Other packaged art

Architect, Bombard, and Druid have extra imported sheets. The respective champion sprite scenes use only the sheets in the battle sprite table.

| Champion | Additional texture names | Texture size |
| --- | --- | --- |
| Architect | `architect_away_sheet.png`, `architect_forward_sheet.png` | 432 × 144 each |
| Bombard | `bombard_away_casting_sheet.png`, `bombard_forward_casting_sheet.png` | 384 × 48 each |
| Bombard | `bombard_away_sheet.png` | 384 × 144 |
| Bombard | `bombard_forward_damage_sheet.png` | 96 × 48 |
| Druid | `druid_away_sheet.png`, `druid_forward_sheet.png` | 896 × 224 each |

Bastion's `res://content/champions/bastion/cutscenes/bastion_start_cutscene.tres` references three 640 × 360 panels.
Its opening cutscene field is empty in the full configuration, as are the fields for the other 11 champions.
The difficulty screen checks that field before playing an opening cutscene. See `res://scenes/run_start/DifficultySelectScene.gd:312`.

## Verification scope

Resource references, frame order counts, speeds, weights, and loop modes come from serialized resources in the installed pack.
Pixel measurements use the decoded WebP payloads from Godot's imported textures.
Runtime trigger findings come from the corresponding GDScript call sites.
A separate headless run requested all 119 clips through `UnitSprite` and resolved all 435 frame entries.
It checked both facing directions, the missing-clip fallback and the standard cast-start request for all 12 champions.
Uses marked unconfirmed have no verified gameplay trigger. Clip durations describe nominal playback at speed 1.
