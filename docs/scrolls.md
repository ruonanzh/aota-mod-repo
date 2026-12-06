# Scrolls

Steam app `3991790`, build `27106769`. The macOS game pack reports Godot `4.7.0` and index fingerprint `89f19763c51f619e`. Counts use the full game configuration.

## How many Scrolls are there?

The original game registers **84 distinct Scroll IDs**. The 12 champion pools contain 81. The common pool contains three. Each ID belongs to exactly one of these pools.

| Source | Eligible before Upgrade changes | Excluded by default | Distinct IDs |
| --- | ---: | ---: | ---: |
| Champion pools | 60 | 21 | 81 |
| Common pool | 3 | 0 | 3 |
| All sources | **63** | **21** | **84** |

Each champion supplies five default Scrolls. The other entries include enhanced versions, merged effects and directly granted Scrolls. Each version with its own ID counts once.
The totals describe the entire catalog. One party draws from a smaller set.

| Scroll power level | Default champion | Conditional champion | Common | Total IDs |
| --- | ---: | ---: | ---: | ---: |
| 1 | 24 | 17 | 2 | 43 |
| 3 | 24 | 4 | 1 | 29 |
| 5 | 12 | 0 | 0 | 12 |

No original Scroll has power level 2 or 4 in this build.

`res://src/GameData.gd:291` selects resources of type `GameSpell` under `res://content/spells` and `res://content/champions`.
Its `get_common_spells()` at line 303 searches `res://content/spells/common`.
Champion membership comes from `spell_pool` in each `res://content/champions/<champion>/<champion>_job.tres`.

An isolated game process loaded all three registries and found 84 total, 81 distinct champion entries and three common entries.
It also counted 60 default champion entries and 63 distinct icon regions.
A second process round-tripped all 84 IDs through the game's Scroll serializer and loader.
It added and removed each common Scroll and confirmed the once-per-run flags persisted in inventory.
It also equipped Medkit, observed the held Scroll and reward pool change, then removed Medkit and checked the reward pool again.

## Rewards, ownership and starting inventory

- The normal reward pool combines the current team members' Scroll pools. The game filters for unlocks and the default exclusion flag.
- Common Scrolls enter when team size equals the three champion roles and the run is outside the tutorial.
- Equipped Upgrades can add or remove candidates before the game filters for power level, explicit exclusions and hidden Scrolls.
- The roll prefers Scrolls absent from inventory, then candidates outside recent rotation. It applies weights after those checks.
- If a mod supplies a team member with an empty pool, the fallback sources candidates from the global registry. All twelve original pools are populated.
- Champion ownership describes a pool relationship. Other effects can grant that Scroll to another team. Architect's Diplomacy can draw a level-three Scroll from outside the team.
- In normal team selection, a profile with a biome win receives the first entry from each selected job's pool. An empty pool enables the signature fallback.
- Gladiator starts with Rush through that path. Her signature field points to Earthquake. Butcher starts with Consume despite a signature field pointing to Gladiator's Rush.

See `res://src/player_data/Player.gd:153`, `res://src/player_data/PlayerInventory.gd:63`, and `res://src/game_state/GameState_SelectingTeamMembers.gd:95`.
See `res://src/Ability.gd:243` and `res://content/champions/architect/upgrades/diplomacy/ChampionPassive_Diplomacy.gd:11` for a cross-team grant.

## Common Scrolls

All three set `limited_to_once_per_run`. Adding one to inventory hides that ID from future normal rewards, even after use.
The camp also hides it once the player level reaches its `hidden_at_level`.
The Scroll power level comes from `power_level`. The player level for hiding it comes from `hidden_at_level`. The last column gives the resource path relative to `res://content/spells/common/`.

| Scroll | Scroll power level | Hide at player level | Effect | Resource |
| --- | ---: | ---: | --- | --- |
| Heroes' Test (`英雄试炼`) | 1 | 3 | Gives Protect to one random Astral without Protect. Grants 25 EXP. | `challenge/challenge_1.tres` |
| Dark Bargain (`黑暗交易`) | 3 | 5 | Gives Protect to every Astral without Protect. Grants 40 EXP per affected Astral. | `challenge/challenge_2.tres` |
| Sacrifice (`献祭`) | 1 | 3 | Deals 2 damage to all champions. Grants 15 EXP per targeted champion. | `sacrifice/sacrifice_1.tres` |

The resources reference `Spell_Challenge.gd`, `Spell_Challenge2.gd` and `Spell_Sacrifice.gd` in the same directories.
For hiding on acquisition and at camp, see `res://src/player_data/PlayerInventory.gd:149` and `res://src/battle_state/BattleState_ViewingVictory.gd:262`.

## Artwork for a Scroll

Each original Scroll binds **one 48 × 48 px square** to `icon_48x48`. All 84 leave `icon_16x16` and `icon_12x12` empty.
The illustration has an irregular pixel silhouette on transparent space. The shared UI provides the frame, level badge and background.

| Texture | Atlas dimensions | Scroll bindings | Distinct regions |
| --- | ---: | ---: | ---: |
| `res://assets/icons/scroll_icons.png` | 768 × 384 | 83 | 62 |
| `res://assets/icons/spell_icons.png` | 768 × 384 | 1 | 1 |

Smokescreen uses the second atlas at `(432,144,48,48)`. Enhanced Scrolls can reuse the same illustration as their base version.
Gladiator’s Rush and Oracle’s White Wind share the same crop at `(576,144)`. The three common Scrolls use three separate regions.

Pixel measurements cover every bound rectangle after decoding both imported textures. The alpha channel contains only 0 and 255 in every crop.
All four corners are fully transparent in every crop. Visible bounding boxes span 24–43 px in width and 24–39 px in height.
The 48 px canvas sets the delivery size. The bounding box describes the painted pixels, which vary by illustration.

`res://ui/button/spell/SpellButton.gd:14` binds the Scroll icon and reads the level badge from `GameLevel.icon_12x12`.
Use the bound atlas region for its pixel dimensions. Levels 1, 3 and 5 use 8 × 10, 12 × 10 and 12 × 10 px crops, respectively.
The button also selects a separate level background.
A usable source example is `res://content/champions/gladiator/spells/earthquake/earthquake.tres`, region `(576,192,48,48)`.
See [Bastion's original icons](../reference/art-samples/README.md#bastion-reference-set) for all five default Scroll crops.

## Making a Scroll mod

| Work item | Original game's contract |
| --- | --- |
| Data and identity | A `GameSpell` carries the displayed name, description, icon, logic script and power level. Use a distinct, stable ID for a new Scroll. |
| Effects | `GameAbility` exposes damage, health, modifier and resource templates, linked abilities, tooltip references and two effect sequences. Populate the slots the implementation reads. |
| Targets and use | The logic class derives from `Spell`. Populate the affected units or tiles for preview. Implement the cast result and synchronize any custom animation with impact. |
| Ordinary champion reward | Add the resource to the intended job pool. Control the starting Scroll through pool order. Use the game registry for saved inventory lookup. |
| Ordinary common reward | Include the resource in both the global registry and the common registry. Verify full-team rewards outside the tutorial. |
| Upgrade-only reward | Set the default exclusion flag. Define its source on the Upgrade. Use the removal and addition arrays for a replacement or merge. |
| Direct grant | Hunter's Sniper grants Hunt on battle start or an Astral death. Its Upgrade removes Aim and its reaction grants Hunt directly. |
| Identity after restart | On startup, the root rebuilds Scroll caches. Register runtime additions after the rebuild and before the game resolves the saved IDs. |
| Art and text | Supply the 48 px icon. Preserve referenced description tokens and provide localized names. Check the preview, card, visible effect and post-cast inventory. |

`res://content/spells/GameSpell.gd:4` defines the default level and availability flags. Its parent is `res://src/game_data/GameAbility.gd`.
`res://src/game_data/GameDataResource.gd:12` resolves the runtime ID. See its `tr_name()` for the behavior of forced IDs.
`res://content/spells/Spell.gd:40` defines target preparation and cast eligibility. `res://src/command/Command_CastSpell.gd:32` removes the inventory copy before executing its effect.
`res://src/player_data/PlayerSpell.gd:14` saves and restores by ID. `res://RootScene.gd:46` calls the cache rebuild.
The Hunt grant is in `res://content/champions/hunter/upgrades/sniper/ChampionPassive_Sniper.gd:6`.

## Complete catalog

Within each champion, entries follow the original pool order. The first row is the starting Scroll under the team-selection condition above.
“Default” means the entry passes the default exclusion flag. Other labels identify the Upgrade that adds or grants the entry.
Coordinates give the top-left pixel of its 48 px crop. Smokescreen uses the alternate sheet identified above.
The English and Simplified Chinese names come from the resource and `res://localization/zh.po`.

### Acolyte

| Scroll | Simplified Chinese | Resource ID | Scroll power level | Availability | Icon x, y |
| --- | --- | --- | ---: | --- | --- |
| Penance | `赎罪` | `SPELL_PENANCE` | 1 | Default | 432, 192 |
| Evoke | `招魂` | `SPELL_EVOKE` | 1 | Default | 432, 144 |
| Psychic Whip | `心灵鞭笞` | `SPELL_PSYCHIC_WHIP` | 3 | Default | 432, 240 |
| Communion | `圣餐` | `SPELL_COMMUNION` | 3 | Default | 432, 288 |
| Reckoning | `清算` | `SPELL_RECKONING` | 5 | Default | 432, 336 |
| Evoke+ | `招魂+` | `SPELL_EVOKE_2` | 1 | Chant | 432, 144 |

### Architect

| Scroll | Simplified Chinese | Resource ID | Scroll power level | Availability | Icon x, y |
| --- | --- | --- | ---: | --- | --- |
| Aggregate | `聚合` | `SPELL_AGGREGATE` | 1 | Default | 672, 336 |
| Second Draft | `二稿` | `SPELL_SECOND_DRAFT` | 1 | Default | 672, 288 |
| Square | `平方` | `SPELL_SQUARE` | 3 | Default | 672, 192 |
| Cube | `立方` | `SPELL_CUBE` | 3 | Default | 672, 144 |
| Eureka | `灵光一闪` | `SPELL_EUREKA` | 5 | Default | 672, 240 |
| Aggregate+ | `聚合+` | `SPELL_AGGREGATE_2` | 1 | Eidetic Memory | 672, 336 |
| Square+ | `平方+` | `SPELL_SQUARE_2` | 3 | Bifocals | 672, 192 |
| Cube+ | `立方+` | `SPELL_CUBE_2` | 3 | Bifocals | 672, 144 |
| Final Draft | `定稿` | `SPELL_FINAL_DRAFT` | 1 | Medkit | 672, 288 |

### Bastion

| Scroll | Simplified Chinese | Resource ID | Scroll power level | Availability | Icon x, y |
| --- | --- | --- | ---: | --- | --- |
| Guard | `守护` | `SPELL_GUARD` | 1 | Default | 96, 192 |
| Calm | `镇定` | `SPELL_CALM` | 1 | Default | 96, 144 |
| Inspire | `鼓舞` | `SPELL_INSPIRE` | 3 | Default | 96, 288 |
| Heroize | `奋勇再战` | `SPELL_HEROIZE` | 3 | Default | 96, 240 |
| Aegis | `神盾` | `SPELL_AEGIS` | 5 | Default | 96, 336 |
| Guard+ | `守护+` | `SPELL_GUARD_2` | 1 | Cover | 96, 192 |

### Bombard

| Scroll | Simplified Chinese | Resource ID | Scroll power level | Availability | Icon x, y |
| --- | --- | --- | ---: | --- | --- |
| Detonate | `引爆` | `SPELL_DETONATE` | 1 | Default | 192, 192 |
| Smokescreen | `烟幕` | `SPELL_SMOKESCREEN` | 1 | Default | 432, 144 |
| Demolish | `爆破` | `SPELL_DEMOLISH` | 3 | Default | 192, 288 |
| Salvo | `齐射` | `SPELL_SALVO` | 3 | Default | 192, 240 |
| Eruption | `喷发` | `SPELL_ERUPTION` | 5 | Default | 192, 336 |
| Detonate+ | `引爆+` | `SPELL_DETONATE_2` | 1 | Dynamite | 192, 192 |

### Butcher

| Scroll | Simplified Chinese | Resource ID | Scroll power level | Availability | Icon x, y |
| --- | --- | --- | ---: | --- | --- |
| Consume | `吞噬` | `SPELL_CONSUME` | 1 | Default | 528, 192 |
| Shadow Wave | `暗影波` | `SPELL_SHADOW_WAVE` | 1 | Default | 528, 144 |
| Terrify | `震慑` | `SPELL_TERRIFY` | 3 | Default | 528, 240 |
| Insanity | `疯狂` | `SPELL_INSANITY` | 3 | Default | 528, 288 |
| Soul Cleave | `灵魂劈斩` | `SPELL_SOUL_CLEAVE` | 5 | Default | 528, 336 |
| Consume+ | `吞噬+` | `SPELL_CONSUME_2` | 1 | Carrion Feeder | 528, 192 |

### Druid

| Scroll | Simplified Chinese | Resource ID | Scroll power level | Availability | Icon x, y |
| --- | --- | --- | ---: | --- | --- |
| Purify | `净化` | `SPELL_PURIFY` | 1 | Default | 336, 144 |
| Regenerate | `自然恢复` | `SPELL_REGENERATE` | 1 | Default | 336, 192 |
| Equinox | `平分秋色` | `SPELL_EQUINOX` | 3 | Default | 336, 240 |
| Proliferate | `增殖` | `SPELL_PROLIFERATE` | 3 | Default | 336, 288 |
| Panacea | `万灵药` | `SPELL_PANACEA` | 5 | Default | 336, 336 |
| Regenerate+ | `自然恢复+` | `SPELL_REGENERATE_2` | 1 | Nature's Rebuke | 336, 192 |

### Gladiator

| Scroll | Simplified Chinese | Resource ID | Scroll power level | Availability | Icon x, y |
| --- | --- | --- | ---: | --- | --- |
| Rush | `全军突进` | `SPELL_RUSH` | 1 | Default | 576, 144 |
| Earthquake | `地震` | `SPELL_EARTHQUAKE` | 1 | Default | 576, 192 |
| Applause | `喝彩` | `SPELL_APPLAUSE` | 3 | Default | 576, 240 |
| Fissure | `裂隙` | `SPELL_FISSURE` | 3 | Default | 576, 288 |
| Whirlwind | `旋风` | `SPELL_WHIRLWIND` | 5 | Default | 576, 336 |
| Earth Spike | `地刺` | `SPELL_EARTH_SPIKE` | 1 | One Two Punch | 576, 192 |

### Hunter

| Scroll | Simplified Chinese | Resource ID | Scroll power level | Availability | Icon x, y |
| --- | --- | --- | ---: | --- | --- |
| Aim | `瞄准` | `SPELL_AIM` | 1 | Default | 624, 144 |
| Sneak | `潜行` | `SPELL_SNEAK` | 1 | Default | 624, 192 |
| Shelter | `藏身处` | `SPELL_SHELTER` | 3 | Default | 624, 288 |
| Trap | `陷阱` | `SPELL_TRAP` | 3 | Default | 624, 240 |
| Deadeye | `锁定猎物` | `SPELL_DEADEYE` | 5 | Default | 624, 336 |
| Hunt | `狩猎` | `SPELL_HUNT` | 1 | Sniper | 624, 144 |

### Oracle

| Scroll | Simplified Chinese | Resource ID | Scroll power level | Availability | Icon x, y |
| --- | --- | --- | ---: | --- | --- |
| Chill | `寒意` | `SPELL_CHILL` | 1 | Default | 384, 144 |
| Count Fates | `推算命数` | `SPELL_COUNT_FATES` | 1 | Default | 384, 192 |
| Foresight | `预见` | `SPELL_FORESIGHT` | 3 | Default | 384, 288 |
| Reflection | `回溯` | `SPELL_REFLECTION` | 3 | Default | 384, 240 |
| Crystallize | `结晶` | `SPELL_CRYSTALLIZE` | 5 | Default | 384, 336 |
| Freeze | `冻结` | `SPELL_FREEZE` | 1 | Cold Snap | 384, 144 |
| White Wind | `白风` | `SPELL_WHITE_WIND` | 1 | Gale | 576, 144 |

### Sorcerer

| Scroll | Simplified Chinese | Resource ID | Scroll power level | Availability | Icon x, y |
| --- | --- | --- | ---: | --- | --- |
| Lightning Bolt | `落雷` | `SPELL_LIGHTNING_BOLT` | 1 | Default | 288, 144 |
| Double Shock | `双重震击` | `SPELL_DOUBLE_SHOCK` | 1 | Default | 288, 288 |
| Lightning Blast | `闪电轰击` | `SPELL_LIGHTNING_BLAST` | 3 | Default | 288, 192 |
| Barrage | `连环齐射` | `SPELL_BARRAGE` | 3 | Default | 288, 240 |
| Incinerate | `焚毁` | `SPELL_INCINERATE` | 5 | Default | 288, 336 |
| Lightning Bolt+ | `落雷+` | `SPELL_LIGHTNING_BOLT_2` | 1 | Storm Call | 288, 144 |
| Lightning Blast+ | `闪电轰击+` | `SPELL_LIGHTNING_BLAST_2` | 3 | Storm Call | 288, 192 |
| Chaos Bolt | `混沌之箭` | `SPELL_CHAOS_BOLT` | 1 | Schism | 288, 288 |

### Templar

| Scroll | Simplified Chinese | Resource ID | Scroll power level | Availability | Icon x, y |
| --- | --- | --- | ---: | --- | --- |
| Intimidate | `威吓` | `SPELL_INTIMIDATE` | 1 | Default | 144, 192 |
| Lunge | `突刺` | `SPELL_LUNGE` | 1 | Default | 144, 144 |
| Enflame | `点燃斗志` | `SPELL_ENFLAME` | 3 | Default | 144, 240 |
| Smite | `惩击` | `SPELL_SMITE` | 3 | Default | 144, 288 |
| Inferno | `炼狱` | `SPELL_INFERNO` | 5 | Default | 144, 336 |
| Intimidate+ | `威吓+` | `SPELL_INTIMIDATE_2` | 1 | Iconoclast | 144, 192 |
| Inner Fire | `心火` | `SPELL_INNER_FIRE` | 1 | Ruby Vintage | 144, 192 |

### Tyrant

| Scroll | Simplified Chinese | Resource ID | Scroll power level | Availability | Icon x, y |
| --- | --- | --- | ---: | --- | --- |
| Repulse | `斥力` | `SPELL_REPULSE` | 1 | Default | 48, 144 |
| Quell | `镇压` | `SPELL_QUELL` | 1 | Default | 48, 192 |
| Call to Arms | `战斗号召` | `SPELL_CALL_TO_ARMS` | 3 | Default | 48, 288 |
| Miasma | `瘴气` | `SPELL_MIASMA` | 3 | Default | 48, 240 |
| Eclipse | `天蚀` | `SPELL_ECLIPSE` | 5 | Default | 48, 336 |
| Repulse+ | `斥力+` | `SPELL_REPULSE_2` | 1 | Dark Aura | 48, 144 |
| Distortion | `扭曲` | `SPELL_DISTORTION` | 3 | Black Magic | 48, 240 |
| Raze | `荡平` | `SPELL_RAZE` | 1 | Salted Earth | 48, 192 |

### Common

| Scroll | Simplified Chinese | Resource ID | Scroll power level | Availability | Icon x, y |
| --- | --- | --- | ---: | --- | --- |
| Heroes' Test | `英雄试炼` | `SPELL_CHALLENGE_1` | 1 | Common | 672, 0 |
| Dark Bargain | `黑暗交易` | `SPELL_CHALLENGE_2` | 3 | Common | 672, 48 |
| Sacrifice | `献祭` | `SPELL_SACRIFICE_1` | 1 | Common | 720, 0 |

See [Champion data and artwork](champions.md) for each job and [Zodiacs and their Moves](zodiacs.md) for Zodiac Moves a champion can equip.
