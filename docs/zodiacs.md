# Zodiacs and Zodiac Moves

## Scope and evidence

Steam app `3991790`, macOS build `27106769`, Godot `4.7.0`, PCK index `89f19763c51f619e`. The application version is 1.0.11.
The audit counted original resources and decoded the installed texture data.
Script references use line numbers reconstructed from compiled GDScript.

Zodiac is `星灵` and Zodiac Move is `星灵行动` in the Simplified Chinese game.
Astral is `天外之族`, an enemy category distinct from Minions.
See `res://localization/zh.po` and `res://content/keywords/{summon,summon_move,astral}.tres`.

## Roster and role restrictions

The base game has **12 Zodiacs and 78 Zodiac Moves**. All 78 inherit `is_real = true`.
Knight `骑士`, Mage `法师`, and Rogue `盗贼` each have 26 Zodiac Moves.
Grace and Honor each have three Zodiac Moves per role. The other ten each have two per role.
Every Zodiac has three achievement-gated Zodiac Moves, one per role. The other 42 Zodiac Move resources have no achievement gate.
All 12 Zodiac resources have an empty achievement gate in this build.

Each champion has one signature Zodiac Move. The leader starts with that Zodiac Move.
Each Zodiac Move identifies its Zodiac in `GameSkill.summon`. The recipient's role must match `GameSkill.role_restriction`.

| Zodiac | Associated champion | Signature Zodiac Move | Knight | Mage | Rogue | Total |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Focus `专注` | Sorcerer `术士` | Heaven's Spear `天穹之矛` | 2 | 2 | 2 | 6 |
| Grace `优雅` | Druid `德鲁伊` | Plane Shift `位面转移` | 3 | 3 | 3 | 9 |
| Greed `贪婪` | Tyrant `暴君` | Siphon `虹吸` | 2 | 2 | 2 | 6 |
| Honor `荣耀` | Bastion `铁壁` | Blinding Light `眩目光束` | 3 | 3 | 3 | 9 |
| Invention `发明` | Bombard `炮手` | Cluster Bomb `集束炸弹` | 2 | 2 | 2 | 6 |
| Memory `记忆` | Acolyte `侍祭` | Open the Gate `开启界门` | 2 | 2 | 2 | 6 |
| Might `威能` | Gladiator `角斗士` | Earthshaker `撼地` | 2 | 2 | 2 | 6 |
| Solitude `孤寂` | Butcher `屠户` | Destiny Chain `命运锁链` | 2 | 2 | 2 | 6 |
| Spite `怨恨` | Hunter `猎手` | Pursuit `追击` | 2 | 2 | 2 | 6 |
| Vision `远见` | Oracle `先知` | Time Loop `时间循环` | 2 | 2 | 2 | 6 |
| Wit `才智` | Architect `建筑师` | Epiphany `顿悟` | 2 | 2 | 2 | 6 |
| Wrath `震怒` | Templar `圣殿骑士` | Judgement `审判` | 2 | 2 | 2 | 6 |

Roster evidence comes from `res://content/summons/<zodiac>/<zodiac>.tres` and its nested Zodiac Move resources.
The champion link is `signature_summon_skill` in `res://content/champions/<champion>/<champion>_job.tres`.
See also `res://src/GameData.gd:199–204,311–348` and `res://src/game_state/GameState_SelectingTeamMembers.gd:108–116`.

## How a Zodiac Move enters play

- A victory with no next scenario flags a Zodiac reward. The final victory of a completed run skips camp. See `res://src/battle_state/BattleState_ViewingVictory.gd:101,277–288,441–531`.
- The reward favors champions with the fewest equipped Zodiac Moves. An all-team tie favors the leader when there is one.
- The reward filters by the recipient's role and both unlock states. It prefers Zodiacs the team does not already have when enough are available.
- The player chooses one offered Zodiac Move. The game appends it to the recipient's `equipped_summon_skills`.
- A Zodiac Move appears as an alternate action beside the champion's base Move or its replacement. See `res://src/unit/UnitChampion.gd:3–12`.
- The default allowance is one use per battle. Repeatable Zodiac Moves can be used again when the champion can act.
- The unlock listener checks for a run victory with any equipped Zodiac Move from the same Zodiac. See `res://content/summons/AchievementListener_SummonSkillUnlocks.gd:3–10`.

### Behavior fields

A Zodiac Move uses `GameSkill`. The code distinguishes the Zodiac with its non-null `summon` reference.
The played effect comes from the Zodiac Move's logic script and templates.

| Example | Verified behavior |
| --- | --- |
| Sky Splitter | Damages targets except Minions. |
| Plane Shift | Teleports the champion to an empty tile and adjusts damage for adjacent units. |
| Moment of Peace | Grants Protect to the acting champion. The Zodiac Move is free to cast. |
| Open the Gate | Damages targets and channels The Host. The Host’s health depends on the number of targets. |
| Solar Blade | Scales damage with equipped team Upgrades. |
| Time Loop | Uses the previous Move through `Skill_CopyPrevious`. |

Inspect the named Zodiac Move resources below and their `logic_script` for targeting, movement, and effect details.

| Field | Use in this build |
| --- | --- |
| `is_free_to_cast` | 13 Zodiac Moves set this flag. Casting a free Zodiac Move does not spend the champion’s base Move or its replacement. |
| `is_repeatable` | Lightspeed, Nothingness, and Consecrate Self set it. |
| `can_path_through_obstacles` | Six Zodiac Moves set it. The targeting state passes the flag to the path finder. |

See `res://src/game_data/GameSkill.gd:4–16`, `res://src/unit/Skill.gd:43–45,86–99`, and `res://src/battle_state/BattleState_PlayerSkillTargeting.gd:392–397`.
See also `res://src/command/Command_ExecuteSkill.gd:31–39`.

## Zodiac Move catalog

Paths are under `res://content/summons/<zodiac>/<move>/<move>.tres`.
Each catalog row gives the file stem. The resource itself supplies the exact `logic_script` path.
**Run victory** means the Zodiac Move links to its Zodiac's `<zodiac>_unlocks.tres`. **Open** means the Zodiac Move has no achievement reference.
Icon coordinates give the top-left pixel in `res://assets/icons/skill_button_icons.png`. Each crop is 48×48 px.
Effect entries give the primary then secondary sequence stems. The optional effect table identifies their asset directories.

### Focus `专注`

| Zodiac Move | Role | Gate | Resource stem | Icon x,y | Effect sequence stems |
| --- | --- | --- | --- | --- | --- |
| Sky Splitter `裂天` | Knight | Open | `sky_splitter` | `48,240` | `sky_laser` |
| Solar Blade `太阳之刃` | Knight | Run victory | `solar_blade` | `240,240` | `sky_laser` |
| Heaven's Spear `天穹之矛` | Mage | Open | `heavens_spear` | `0,240` | `ribbon_beam_sfx`, `sky_laser` |
| Intercession `介入` | Mage | Run victory | `intercession` | `96,240` | `thin_lightning_bolt`, `sky_laser` |
| Tempest Coil `风暴盘绕` | Rogue | Open | `tempest_coil` | `144,240` | `thin_lightning_bolt`, `sky_laser` |
| Twister `龙卷风` | Rogue | Run victory | `twister` | `192,240` | `thin_lightning_bolt`, `sky_laser` |

### Grace `优雅`

| Zodiac Move | Role | Gate | Resource stem | Icon x,y | Effect sequence stems |
| --- | --- | --- | --- | --- | --- |
| Lightspeed `光速` | Knight | Run victory | `lightspeed` | `96,288` | `fireball_yellow_sfx` |
| Reverse Polarity `极性反转` | Knight | Open | `reverse_polarity` | `240,288` | `fireball_yellow_sfx` |
| Vortex Point `涡旋点` | Knight | Open | `vortex_point` | `144,288` | `fireball_yellow_sfx` |
| Blink Strike `闪现突袭` | Mage | Run victory | `blink_strike` | `0,288` | `fireball_yellow_sfx` |
| Perfect Form `完美形态` | Mage | Open | `perfect_form` | `432,288` | None |
| Plane Shift `位面转移` | Mage | Open | `plane_shift` | `192,288` | `fireball_yellow_sfx` |
| Doppelganger `分身` | Rogue | Run victory | `doppelganger` | `336,288` | `fireball_yellow_sfx` |
| Glide `滑翔` | Rogue | Open | `glide` | `384,288` | None |
| Phase Leap `相位跃迁` | Rogue | Open | `phase_leap` | `48,288` | `fireball_yellow_sfx` |

### Greed `贪婪`

| Zodiac Move | Role | Gate | Resource stem | Icon x,y | Effect sequence stems |
| --- | --- | --- | --- | --- | --- |
| Aberrant Growth `畸形生长` | Knight | Run victory | `aberrant_growth` | `144,96` | `cult_burst` |
| Siphon `虹吸` | Knight | Open | `siphon` | `96,96` | `red_dagger` |
| Blood Rite `鲜血仪式` | Mage | Open | `blood_rite` | `48,96` | `red_dagger`, `absorb_green` |
| Totality `通吃` | Mage | Run victory | `totality` | `192,96` | `drain_black` |
| Bloodlust `嗜血` | Rogue | Open | `bloodlust` | `0,96` | `red_dagger`, `absorb_green` |
| Equalize `均衡` | Rogue | Run victory | `equalize` | `240,96` | None |

### Honor `荣耀`

| Zodiac Move | Role | Gate | Resource stem | Icon x,y | Effect sequence stems |
| --- | --- | --- | --- | --- | --- |
| Blinding Light `眩目光束` | Knight | Open | `blinding_light` | `192,48` | `pulse_white_vfx` |
| Rescue `救援` | Knight | Open | `rescue` | `336,48` | `pulse_white_vfx` |
| Sanctuary `庇护所` | Knight | Run victory | `sanctuary` | `0,48` | `pulse_white_vfx` |
| Born Again `死而复生` | Mage | Run victory | `born_again` | `432,48` | `pulse_white_vfx` |
| Hope's Return `希望重现` | Mage | Open | `hopes_return` | `144,48` | `pulse_white_vfx` |
| Moment of Peace `片刻安宁` | Mage | Open | `moment_of_peace` | `48,48` | `wind_white_vfx` |
| Mercy and Fury `慈悲与怒火` | Rogue | Open | `mercy_and_fury` | `96,48` | `pulse_white_vfx` |
| Valiant Dive `英勇俯冲` | Rogue | Open | `valiant_dive` | `384,48` | None |
| Wonder Guard `神奇护盾` | Rogue | Run victory | `wonder_guard` | `240,48` | `pulse_white_vfx` |

### Invention `发明`

| Zodiac Move | Role | Gate | Resource stem | Icon x,y | Effect sequence stems |
| --- | --- | --- | --- | --- | --- |
| Cluster Bomb `集束炸弹` | Knight | Open | `cluster_bomb` | `0,528` | None |
| Iron Body `钢铁身躯` | Knight | Run victory | `iron_body` | `48,528` | `explosion_sfx`, `earth_impact` |
| Geomancy `地脉术` | Mage | Open | `geomancy` | `96,528` | `explosion_sfx` |
| Motherlode `就地取材` | Mage | Run victory | `motherlode` | `144,528` | None |
| Capitalize `物尽其用` | Rogue | Open | `capitalize` | `192,528` | `explosion_sfx` |
| Terraform `地形改造` | Rogue | Run victory | `terraform` | `240,528` | `explosion_sfx` |

### Memory `记忆`

| Zodiac Move | Role | Gate | Resource stem | Icon x,y | Effect sequence stems |
| --- | --- | --- | --- | --- | --- |
| Nothingness `虚无` | Knight | Run victory | `nothingness` | `0,336` | `drain_black` |
| Osmosis `生命转移` | Knight | Open | `osmosis` | `48,336` | None |
| Open the Gate `开启界门` | Mage | Open | `open_the_gate` | `96,336` | None |
| Transfigure `夺命塑形` | Mage | Run victory | `transfigure` | `144,336` | `drain_black` |
| Invitation Beyond `异界召唤` | Rogue | Open | `invitation_beyond` | `192,336` | None |
| Void Link `虚空联结` | Rogue | Run victory | `void_link` | `240,336` | None |

### Might `威能`

| Zodiac Move | Role | Gate | Resource stem | Icon x,y | Effect sequence stems |
| --- | --- | --- | --- | --- | --- |
| Overwhelm `压制` | Knight | Open | `overwhelm` | `0,144` | `earth_impact` |
| Verdant Blitz `苍翠突袭` | Knight | Run victory | `verdant_blitz` | `48,144` | `earth_impact` |
| Circle of Life `生命循环` | Mage | Run victory | `circle_of_life` | `144,144` | `vines_thick` |
| Overgrowth `蔓生` | Mage | Open | `overgrowth` | `96,144` | `vines_thick` |
| Earthshaker `撼地` | Rogue | Open | `earthshaker` | `192,144` | `earth_impact` |
| Stampede `奔踏` | Rogue | Run victory | `stampede` | `240,144` | `earth_impact` |

### Solitude `孤寂`

| Zodiac Move | Role | Gate | Resource stem | Icon x,y | Effect sequence stems |
| --- | --- | --- | --- | --- | --- |
| Gauntlet `考验` | Knight | Run victory | `gauntlet` | `48,192` | `pulse_white_vfx` |
| Silent Call `无声召唤` | Knight | Open | `silent_call` | `0,192` | `pulse_white_vfx` |
| Cull the Weak `淘汰弱者` | Mage | Run victory | `cull_the_weak` | `240,192` | `pulse_white_vfx`, `drain_black` |
| Doom `厄运` | Mage | Open | `doom` | `192,192` | `drain_black`, `fireball_grey_sfx` |
| Death's Echo `死亡回响` | Rogue | Run victory | `deaths_echo` | `96,192` | `pulse_white_vfx`, `fireball_grey_sfx` |
| Destiny Chain `命运锁链` | Rogue | Open | `destiny_chain` | `144,192` | `pulse_white_vfx` |

### Spite `怨恨`

| Zodiac Move | Role | Gate | Resource stem | Icon x,y | Effect sequence stems |
| --- | --- | --- | --- | --- | --- |
| Flash of Talons `利爪闪击` | Knight | Open | `flash_of_talons` | `0,480` | None |
| Stalk `尾随` | Knight | Run victory | `stalk` | `48,480` | None |
| Razor Wing `翼刃` | Mage | Run victory | `razor_wing` | `96,480` | None |
| Sharpen `磨砺` | Mage | Open | `sharpen` | `144,480` | None |
| Predator Rush `猛扑` | Rogue | Run victory | `predator_rush` | `192,480` | None |
| Pursuit `追击` | Rogue | Open | `pursuit` | `240,480` | None |

### Vision `远见`

| Zodiac Move | Role | Gate | Resource stem | Icon x,y | Effect sequence stems |
| --- | --- | --- | --- | --- | --- |
| Mana Rift `魔能裂隙` | Knight | Run victory | `mana_rift` | `0,384` | `pulse_white_vfx` |
| Stutter Step `碎步` | Knight | Open | `stutter_step` | `48,384` | None |
| Duplicate `卷轴复刻` | Mage | Run victory | `duplicate` | `96,384` | `pulse_white_vfx` |
| Time Loop `时间循环` | Mage | Open | `time_loop` | `144,384` | None |
| Reincarnate `转生` | Rogue | Run victory | `reincarnate` | `192,384` | None |
| Temporal Shunt `时间折返` | Rogue | Open | `temporal_shunt` | `240,384` | `drain_black` |

### Wit `才智`

| Zodiac Move | Role | Gate | Resource stem | Icon x,y | Effect sequence stems |
| --- | --- | --- | --- | --- | --- |
| Breakthrough `借势破局` | Knight | Run victory | `breakthrough` | `0,576` | `cage_sfx` |
| Combat Study `实战研习` | Knight | Open | `combat_study` | `48,576` | `cage_sfx` |
| Esoterica `秘卷` | Mage | Open | `esoterica` | `96,576` | `cage_sfx` |
| Gambit `留一手` | Mage | Run victory | `gambit` | `144,576` | None |
| Epiphany `顿悟` | Rogue | Open | `epiphany` | `192,576` | `cage_sfx` |
| Sleight of Hand `偷梁换柱` | Rogue | Run victory | `sleight_of_hand` | `240,576` | `cage_sfx` |

### Wrath `震怒`

| Zodiac Move | Role | Gate | Resource stem | Icon x,y | Effect sequence stems |
| --- | --- | --- | --- | --- | --- |
| Judgement `审判` | Knight | Open | `judgement` | `0,432` | `fireball_red_sfx` |
| Martyrdom `殉道` | Knight | Run victory | `martyrdom` | `48,432` | None |
| Burning Devotion `虔心如火` | Mage | Run victory | `burning_devotion` | `96,432` | `fireball_red_sfx` |
| Flagellation `鞭笞` | Mage | Open | `flagellation` | `144,432` | `fireball_red_sfx` |
| Consecrate Self `自我祝圣` | Rogue | Run victory | `consecrate_self` | `192,432` | `fireball_red_sfx` |
| Sacred Flame `圣焰` | Rogue | Open | `sacred_flame` | `240,432` | None |

## Art and audio

### Texture slots

All stock Zodiac portraits, symbols, and Zodiac Move icons use alpha 0 or 255.
The measurements use decoded pixel alpha. They do not describe the fade applied during play.
The alpha bounds use inclusive coordinates relative to each crop.

| Slot | Stock format and shape | Where it appears |
| --- | --- | --- |
| `GameSummon.icon_large` | Irregular pixel-art silhouette. Its crop is 88–102 px wide and 100–128 px high. All 48 crop corners are transparent. | Codex, reward reveal, unlock overlays, and cast entrance. |
| `GameSummon.icon_16x16` | 16×16 pixel symbol. It fills the crop bounds but leaves 20–102 pixels transparent. Some symbols touch a corner. | Codex tabs, description cards, action panel, acquisition popups. |
| `GameSkill.icon_48x48` | 48×48 pixel icon. The art is roughly circular with transparent margins and occasional protrusions. All four corners are transparent. | Battle action HUD, Codex, region reward choices, and unlock overlay. |

The 78 Zodiac Move icon crops each contain 1,141–1,173 opaque pixels. Their transparent backgrounds account for 1,131–1,163 pixels.
Across icon crops, visible left edges start at x=3–5. Right edges end at x=42–44. Top edges start at y=2–5.
Bottom edges end at y=42–47. The art can touch the bottom edge.
The round shape is in the source pixels. The Codex and action HUD also use a shared `IconClip` control. Preview the final shape in those buttons.

The portrait atlas is `res://content/summons/large_summon_icons.png`, 600×256 px.
The symbol atlas is `res://assets/icons/summon_icons.png`, 96×32 px.
The shared Move icon atlas is `res://assets/icons/skill_button_icons.png`, 576×760 px. It also contains other types of Move icons.

| Zodiac | Portrait crop x,y,w,h | Visible portrait bounds x0,y0,x1,y1 | Portrait shape | Symbol x,y | Cinematic RGB |
| --- | --- | --- | --- | --- | --- |
| Focus | `500,0,100,128` | `0,0,98,126` | Coiled green serpent | `80,0` | `126,210,177` |
| Grace | `0,0,102,128` | `0,1,99,127` | Yellow winged figure | `0,0` | `216,209,6` |
| Greed | `102,0,88,111` | `0,16,87,110` | Red eye with trailing orbs | `16,0` | `154,25,25` |
| Honor | `203,0,97,128` | `0,12,93,122` | Blue winged figure | `32,0` | `31,107,233` |
| Invention | `1,128,98,128` | `0,0,97,127` | Orange armored horse | `0,16` | `241,105,34` |
| Memory | `200,128,100,128` | `4,1,95,123` | Green floating mask | `32,16` | `29,195,129` |
| Might | `302,12,97,116` | `3,8,96,107` | Gold tree with exposed roots | `48,0` | `180,174,2` |
| Solitude | `400,0,100,100` | `0,1,99,99` | Dark cloaked figure | `64,0` | `61,61,82` |
| Spite | `300,128,100,128` | `1,0,99,127` | White and gray diving bird | `48,16` | `255,255,255` |
| Vision | `500,128,100,128` | `6,0,94,127` | Blue hooded figure with staff | `80,16` | `31,107,233` |
| Wit | `402,129,97,127` | `0,0,96,126` | Orange figure reading a book | `64,16` | `250,144,98` |
| Wrath | `100,128,100,128` | `0,0,99,127` | Red flame figure | `16,16` | `219,36,36` |

The portrait is assigned in `res://ui/codex/SummonCodexPage.gd:77–85` and `res://src/context/CinematicsController.gd:126–162`.
The reward screen reads the Zodiac Move icon and portrait at `res://ui/camp/SummonRewardScreen.gd:74–89`.
The battle HUD and Codex button read `icon_48x48` directly. See `res://ui/action_panel/detail_hud/UnitDetailHud.gd:144–154` and `res://ui/codex/SkillButton.gd:9–18`.
See `res://ui/codex/codex_skill_button.tscn` and `res://ui/action_panel/detail_hud/skill_panel_button.tscn` for the clip and button art.
The stock small symbol is assigned at `res://ui/codex/SummonCodex.gd:85–98` and `res://src/context/CinematicsController.gd:169–175`.

### Shared casting and reward graphics

The portrait is a static cutout. The cast code overlays it at the texture's native size and animates its scale and opacity.
The cast and reward reuse the same loop scene. They tint the loop and particles with `cinematic_color`.
The cast also tints the map. The loop uses four 80×100 rear frames and an empty front frame.
The rear frames form the aura behind the champion at offset `0,-30` in the scene.
See `res://src/unit/Skill_Player.gd:132–160,190–191` and `res://ui/camp/SummonRewardScreen.gd:290–320`.

| Asset under `res://` | Size and transparency | Use |
| --- | --- | --- |
| `content/summons/summon_loop_large_greyscale_sheet.png` | 320×100 px. Four 80×100 frames, binary alpha. | `summon_vfx_sprite.tscn` uses them as the rear loop. The front loop's sole frame is empty. |
| `assets/particles/summon_particle_sprite_sheet.png` | 35×7 px. Five 7×7 regions, binary alpha. | `assets/particles/summon_particle_texture.tscn` supplies the sparkles. |
| `ui/reward_banner_backround_sheet.png` | 222×180 px, binary alpha. Both scenes use crop `0,120,222,60`. | Reward screen and Zodiac Move unlock overlay title art. |
| `assets/maps/summon_reward_tile_sheet.png` | 640×360 px, fully opaque. | Full-size tile in `assets/maps/summon_reward_map.tscn`. |
| `ui/action_panel/hud_slot_sheet.png` | 540×540 px, binary alpha. The Codex and HUD use 54×54 crops. | Shared button frames and icon clip art. |
| `assets/icons/lock_icons.png` | 240×96 px, binary alpha. The Codex button uses 32×32 crops. | Locked and unavailable Zodiac Move overlays. |
| `assets/icons/role_icons.png` | 128×128 px, binary alpha. The Zodiac panels use 16×16 crops. | Role markers in the Codex and the unlock overlay. |
| `ui/action_panel/summon_card_central.png` | 460×94 px, binary alpha. | Central Zodiac Move background in `ui/action_panel/detail_hud/unit_detail_hud.tscn`. |
| `ui/header/summon_border.png` | 640×360 px, binary alpha. Its visible pixels occupy x=0–126. | Left targeting border in `root_scene.tscn` and `ui/HUD.gd:356–373`. |

The pack also contains these named textures. The inspected scripts and scenes did not establish a current Zodiac display slot for them.

| Pack texture | Measured size |
| --- | --- |
| `assets/maps/summon_reward_header_background.png` | 320×90 px |
| `content/summons/summon_loop_sheet.png` | 320×100 px |
| `scenes/world_map/summon_icon_background.png` | 24×24 px |
| `scenes/world_map/world_map_summon_card_background.png` | 340×121 px |
| `ui/action_panel/detail_hud/side_card_summon.png` | 461×96 px |
| `ui/action_panel/detail_hud/unit_hud_background_summon.png` | 160×80 px |
| `ui/action_panel/summon_skill_name_background.png` | 154×20 px |

They use binary alpha. Use the confirmed source links above to select the relevant interface asset.

### Optional sound and effects for each Zodiac Move

The Zodiac holds `entering_sfx` and `entered_sfx` sequences. The cast uses these at the entrance and after the portrait appears.
Focus combines a custom entrance sound with the shared camera shakes. Its second sequence has a camera shake without a sound.
Each Zodiac Move can separately bind `primary_sfx` and `secondary_sfx`. This build has 56 Zodiac Moves with a primary sequence and 10 with a secondary sequence.
Other behavior can generate effects from the Zodiac Move script or from events.

See `res://assets/sfx/SpecialEffectSequence.gd:2–17` for sound, effect, and camera fields.
See `res://assets/sfx/VisualEffect.gd:1–31` for the animation, register frame, and layering fields.

| Sequence directory under `res://assets/sfx/` | Measured sheet canvas |
| --- | --- |
| `absorb/` | Green absorb 1,400×100 px. |
| `cage/` | Front 960×112 px. Rear 576×112 px. |
| `cult_deprecated/` | Burst 890×109 px. Sacrifice 1,216×47 px. |
| `dagger/` | Red rear 792×64 px. Red front 936×64 px. |
| `drain/` | Black drain 1,400×100 px. |
| `earth_impact/` | Front and rear 2,400×120 px each. |
| `explosion/` | Explosion 960×96 px. |
| `fireball/` | Grey, red, and yellow each 1,100×100 px. |
| `lightning/` | Lightning bolt 1,078×320 px. |
| `pulse/` | White pulse 1,600×100 px. |
| `ribbon_beam/` | Ribbon beam 1,012×360 px. |
| `sky_laser/` | Sky laser 2,646×360 px. |
| `vines/` | Front and rear 1,824×80 px each. |
| `wind/` | White front and rear 960×120 px each. |

The table covers effect families linked from the catalog rows. Read each sequence resource for its chosen animation. The files use binary alpha and transparent corners.
Some scenes contain color variants. Read `VisualEffect.animation_name` and the scene's `SpriteFrames` to find the selected regions.
For example, `focus/heavens_spear/heavens_spear.tres` links ribbon beam as primary and sky laser as secondary.

## Making a mod

1. Change the Zodiac's texture fields and `cinematic_color` for a redesign. Keep its IDs stable to preserve save references.
2. Give a new Zodiac Move a stable ID. Bind `summon`, `role_restriction` and `logic_script`. Set `GameSkill.icon_48x48` to the Zodiac Move icon. Configure its templates and effects.
3. Set `GameSummon.icon_large` to the Zodiac portrait and `GameSummon.icon_16x16` to its symbol. Add eligible Zodiac Moves. To give a leader a starting Zodiac Move, set the champion job’s `signature_summon_skill`.
4. Add your own textures. Use a transparent portrait near 100×128 px, a 16×16 symbol, and 48×48 Zodiac Move icons.
5. Bind each custom animation's regions and register frame. Check the rear and front layers around the champion.
6. Ship the mod's own sources under `your_mods/<mod_directory_name>/`. Call `validate_mod` before installing.

A new behavior usually extends `Skill_Player`. A Zodiac Move such as Time Loop uses `Skill_CopyPrevious`.
A Zodiac Move can configure damage, health, modifiers, resource changes, referenced Scrolls, and effects.
Use the same Zodiac resource instance and the stock role resource when linking an added Zodiac Move.
For the data fields, see `res://src/game_data/GameAbility.gd:2–72` and `res://content/summons/GameSummon.gd:2–13`.
For construction, see `res://src/context/UnitFactory.gd:102–111`.

The stock scanners walk `res://content/summons/` and build separate cached arrays for Zodiacs and Zodiac Moves.
For mod resources outside the stock scan path, check that both arrays contain the intended resources.
`RootScene._ready()` rebuilds the Zodiac Move cache before the game loop starts. Register in time for save restoration and Codex initialization.
The save stores the equipped Zodiac Move ID and resolves it against the Zodiac Move registry. A missing ID causes the game to discard that Zodiac Move.
See `res://RootScene.gd:43–47,111–128`, `res://src/GameData.gd:9–30,311–348`, and `res://src/player_data/PlayerTeamMember.gd:44–45,70–79`.

The current Codex has 12 Zodiac tabs and three Zodiac Move buttons per role.
Extend the relevant controls before adding a 13th Zodiac or a fourth Zodiac Move in one Zodiac role.
Test reward selection and Codex access separately. Check that a cold launch restores the selected Zodiac Move ID.
See `res://ui/codex/summon_codex.tscn`, `res://ui/codex/codex_role_skill_set.tscn`, and `res://ui/codex/SummonCodex.gd:56–100`.

An isolated macOS game process confirmed the 12 Zodiac resources, all 78 Zodiac Moves, 26 per role and three achievement-gated Zodiac Moves per Zodiac.
See the [champion guide](champions.md) for the leader's starting Zodiac Move and the [Scroll guide](scrolls.md) for consumable rewards.

## Reproducing the measurements

Use the resource fields to read each `AtlasTexture.region`. Follow the referenced PNG's `.import` entry to its exported `.ctex`.
The inspected textures use lossless WebP payloads. Decode them to RGBA and count pixels at alpha 0, alpha 255, and values between.
The tables use source pixel dimensions before game UI scaling. The audit covers the original assets and serialized settings.
