# Original artwork samples

These 174 samples come from the macOS game pack for version 1.0.11, Steam build `27106769`, pack index `89f19763c51f619e`.
The tables group the samples by use. The [Bastion reference set](#bastion-reference-set) includes every Upgrade and all five default Scrolls.

See the [champion guide](../../docs/champions.md), [Scroll guide](../../docs/scrolls.md), and [Zodiac guide](../../docs/zodiacs.md) for bindings and production sizes.
The [source manifest](sources.json) lists the original resource, texture, crop, pixel dimensions and SHA-256 for each sample.
Crop coordinates start at the upper-left corner and list x, y, width and height.

PNGs preserve the original pixels and transparency. APNG previews preserve frame order, repeated frames, duration and loop mode.
A single-frame pose uses PNG. Its timing remains in the manifest. Frame duration in seconds equals `weight / fps`.
The game applies layer offsets, tint and mirroring at runtime.

| Champion portrait | Scroll icon | Zodiac portrait |
| --- | --- | --- |
| ![Bastion](champion-portrait/bastion_job.png) | ![Smokescreen](scroll-champion/spell_smokescreen.png) | ![Focus](zodiac-portrait/summon_focus.png) |

## Champions and roles

| Use | Samples |
| --- | --- |
| Large portraits | [bastion_job](champion-portrait/bastion_job.png), [oracle_job](champion-portrait/oracle_job.png), [gladiator_job](champion-portrait/gladiator_job.png) |
| Face crops | [bastion_job](champion-face/bastion_job.png), [oracle_job](champion-face/oracle_job.png), [gladiator_job](champion-face/gladiator_job.png) |
| Small champion icons | [bastion_job](champion-small/bastion_job.png), [oracle_job](champion-small/oracle_job.png), [gladiator_job](champion-small/gladiator_job.png) |
| Base Move icons | [skill_bastion_skill](champion-move/skill_bastion_skill.png), [skill_oracle_skill](champion-move/skill_oracle_skill.png), [skill_gladiator_skill](champion-move/skill_gladiator_skill.png) |
| Replacement Move icons | [skill_bastion_skill_shieldmaster](champion-replacement-move/skill_bastion_skill_shieldmaster.png), [skill_oracle_skill_prophecy](champion-replacement-move/skill_oracle_skill_prophecy.png), [skill_gladiator_skill_calisthenics](champion-replacement-move/skill_gladiator_skill_calisthenics.png) |
| Leader Upgrades | [chivalry](upgrade-leader/chivalry.png), [future_sight](upgrade-leader/future_sight.png), [warcry](upgrade-leader/warcry.png) |
| Solo Upgrades | [oasis_crystal](upgrade-solo/oasis_crystal.png), [dreamcatcher](upgrade-solo/dreamcatcher.png), [axe_boomerang](upgrade-solo/axe_boomerang.png) |
| Pair Upgrades | [rune_of_resonance](upgrade-pair/rune_of_resonance.png), [consultation](upgrade-pair/consultation.png), [acrobatics](upgrade-pair/acrobatics.png) |
| Role portraits | [knight_role](role-icon_48x48/knight_role.png), [mage_role](role-icon_48x48/mage_role.png), [rogue_role](role-icon_48x48/rogue_role.png) |
| Role symbols | [knight_role](role-icon_16x16/knight_role.png), [mage_role](role-icon_16x16/mage_role.png), [rogue_role](role-icon_16x16/rogue_role.png) |
| Small role symbols | [knight_role](role-icon_12x12/knight_role.png), [mage_role](role-icon_12x12/mage_role.png), [rogue_role](role-icon_12x12/rogue_role.png) |
| Battle sprite sheets | [bastion](champion-spritesheet/bastion.png), [oracle](champion-spritesheet/oracle.png), [gladiator](champion-spritesheet/gladiator.png) |
| Battle shadows | [shadow_big](champion-shadow/shadow_big.png), [shadow_small](champion-shadow/shadow_small.png) |
| Cutscene panels | [bastion_start_cutscene_panel_1](cutscene-panel/bastion_start_cutscene_panel_1.png), [bastion_start_cutscene_panel_2](cutscene-panel/bastion_start_cutscene_panel_2.png), [bastion_start_cutscene_panel_3](cutscene-panel/bastion_start_cutscene_panel_3.png) |
| Additional champion sheets | [architect_away_sheet](extra-champion-sheets/architect_away_sheet.png), [bombard_forward_casting_sheet](extra-champion-sheets/bombard_forward_casting_sheet.png), [druid_away_sheet](extra-champion-sheets/druid_away_sheet.png) |
| Additional shared atlases | [champion_victory_sheet](extra-champion-atlas/champion_victory_sheet.png), [skill_icons_80px](extra-champion-atlas/skill_icons_80px.png), [champion_portraits](extra-champion-atlas/champion_portraits.png) |

## Bastion reference set

The Upgrade icons use 24 × 24 fully opaque crops. The default Scroll icons use 48 × 48 crops with transparent corners.
Use the `resource_id` from the [source manifest](sources.json) as `reference` in `generate_2d_asset`.
Guard+ shares the Guard crop and uses the Guard sample.

| Use | Original icons |
| --- | --- |
| Base Move | [Force of Will](champion-move/skill_bastion_skill.png) |
| Leader Upgrade | [Chivalry](upgrade-leader/chivalry.png) |
| Solo Upgrades | [Oasis Crystal](upgrade-solo/oasis_crystal.png), [Helping Hand](upgrade-solo/helping_hand.png), [Cover](upgrade-solo/cover.png), [Barrier Burst](upgrade-solo/barrier_burst.png), [Static Shield](upgrade-solo/static_shield.png) |
| Solo Upgrades | [Formation](upgrade-solo/formation.png), [Titanic Strength](upgrade-solo/titanic_strength.png), [Shield Toss](upgrade-solo/shield_toss.png), [Shieldmaster](upgrade-solo/shieldmaster.png), [Dawn Mirror](upgrade-solo/dawn_mirror.png) |
| Pair Upgrades | [Rune of Resonance](upgrade-pair/rune_of_resonance.png), [Meditation](upgrade-pair/meditation.png), [Battlefield Memorial](upgrade-pair/battlefield_memorial.png), [Night Watch](upgrade-pair/night_watch.png) |
| Pair Upgrades | [Mithril Mail](upgrade-pair/mithril_mail.png), [Dispel](upgrade-pair/dispel.png), [Crumple](upgrade-pair/crumple.png), [Runic Hammer](upgrade-pair/runic_hammer.png) |
| Default Scrolls | [Guard](scroll-champion/spell_guard.png), [Calm](scroll-champion/spell_calm.png), [Inspire](scroll-champion/spell_inspire.png), [Heroize](scroll-champion/spell_heroize.png), [Aegis](scroll-champion/spell_aegis.png) |

## Scrolls

| Use | Samples |
| --- | --- |
| Default champion Scrolls | [spell_smokescreen](scroll-champion/spell_smokescreen.png), [spell_rush](scroll-champion/spell_rush.png), [spell_earthquake](scroll-champion/spell_earthquake.png) |
| Conditional champion Scrolls | [spell_hunt](scroll-conditional/spell_hunt.png), [spell_detonate_2](scroll-conditional/spell_detonate_2.png), [spell_white_wind](scroll-conditional/spell_white_wind.png) |
| Common Scrolls | [spell_challenge_1](scroll-common/spell_challenge_1.png), [spell_challenge_2](scroll-common/spell_challenge_2.png), [spell_sacrifice_1](scroll-common/spell_sacrifice_1.png) |
| Level badges | [level_1](scroll-level/level_1.png), [level_3](scroll-level/level_3.png), [level_5](scroll-level/level_5.png) |
| Level backgrounds | [0-0-54-54](scroll-level-back/0-0-54-54.png), [54-0-54-54](scroll-level-back/54-0-54-54.png), [108-0-54-54](scroll-level-back/108-0-54-54.png) |
| Scroll interface textures | [scroll_card](scroll-interface/scroll_card.png), [spell_border](scroll-interface/spell_border.png), [spell_reward_background_sheet](scroll-interface/spell_reward_background_sheet.png) |
| Reward backgrounds | [0-0-132-86](scroll-reward-frame/0-0-132-86.png), [0-86-132-86](scroll-reward-frame/0-86-132-86.png), [132-0-88-86](scroll-reward-frame/132-0-88-86.png) |

## Zodiacs and shared controls

| Use | Samples |
| --- | --- |
| Zodiac portraits | [summon_focus](zodiac-portrait/summon_focus.png), [summon_grace](zodiac-portrait/summon_grace.png), [summon_greed](zodiac-portrait/summon_greed.png) |
| Zodiac symbols | [summon_focus](zodiac-symbol/summon_focus.png), [summon_grace](zodiac-symbol/summon_grace.png), [summon_greed](zodiac-symbol/summon_greed.png) |
| Zodiac Move icons | [skill_heavens_spear](zodiac-move/skill_heavens_spear.png), [skill_cluster_bomb](zodiac-move/skill_cluster_bomb.png), [skill_earthshaker](zodiac-move/skill_earthshaker.png) |
| Rear aura frames | [0-0-80-100](zodiac-aura-frame/0-0-80-100.png), [80-0-80-100](zodiac-aura-frame/80-0-80-100.png), [160-0-80-100](zodiac-aura-frame/160-0-80-100.png) |
| Complete rear aura loop | [loop-back](zodiac-aura-loop/loop-back.apng) |
| Particle frames | [28-0-7-7](zodiac-particle/28-0-7-7.png), [0-0-7-7](zodiac-particle/0-0-7-7.png), [7-0-7-7](zodiac-particle/7-0-7-7.png) |
| Reward header | [0-120-222-60](reward-banner/0-120-222-60.png) |
| Button borders | [216-54-54-54](hud-frame/216-54-54-54.png), [270-54-54-54](hud-frame/270-54-54-54.png), [162-54-54-54](hud-frame/162-54-54-54.png) |
| Lock overlays | [64-64-32-32](hud-lock/64-64-32-32.png), [64-16-32-32](hud-lock/64-16-32-32.png), [176-32-16-16](hud-lock/176-32-16-16.png) |
| Zodiac interface textures | [summon_card_central](zodiac-interface/summon_card_central.png), [summon_border](zodiac-interface/summon_border.png), [summon_reward_tile_sheet](zodiac-interface/summon_reward_tile_sheet.png) |
| Additional Zodiac textures with unconfirmed display slots | [summon_icon_background](extra-zodiac-ui/summon_icon_background.png), [side_card_summon](extra-zodiac-ui/side_card_summon.png), [summon_reward_header_background](extra-zodiac-ui/summon_reward_header_background.png) |

## Effects

| Use | Samples |
| --- | --- |
| Champion Move effects | [skill_gladiator_skill](champion-move-vfx/skill_gladiator_skill.apng), [skill_hunter_skill](champion-move-vfx/skill_hunter_skill.apng), [skill_architect_skill](champion-move-vfx/skill_architect_skill.apng) |
| Scroll effects | [spell_earthquake](scroll-vfx/spell_earthquake.apng), [spell_chill](scroll-vfx/spell_chill.apng), [spell_detonate](scroll-vfx/spell_detonate.apng) |
| Zodiac Move effects | [skill_heavens_spear](zodiac-move-vfx/skill_heavens_spear.apng), [skill_epiphany](zodiac-move-vfx/skill_epiphany.apng), [skill_judgement](zodiac-move-vfx/skill_judgement.apng) |
| Rear layers | [gladiator](vfx-rear-layer/gladiator.apng), [druid](vfx-rear-layer/druid.apng), [architect](vfx-rear-layer/architect.apng) |
| Effect sprite sheets | [gladiator](vfx-spritesheet/gladiator.png), [druid](vfx-spritesheet/druid.png), [architect](vfx-spritesheet/architect.png) |

## Champion animation clips

| Use | Samples |
| --- | --- |
| `aim_forward` | [bastion](animation/aim_forward/bastion.png) |
| `aimcancel_forward` | [bastion](animation/aimcancel_forward/bastion.png) |
| `aimstart_forward` | [bastion](animation/aimstart_forward/bastion.apng) |
| `cast_cancel_forward` | [butcher](animation/cast_cancel_forward/butcher.png) |
| `cast_forward` | [bastion](animation/cast_forward/bastion.apng), [oracle](animation/cast_forward/oracle.apng), [gladiator](animation/cast_forward/gladiator.apng) |
| `cast_start_forward` | [butcher](animation/cast_start_forward/butcher.png) |
| `castcancel_forward` | [bastion](animation/castcancel_forward/bastion.png), [oracle](animation/castcancel_forward/oracle.png), [gladiator](animation/castcancel_forward/gladiator.png) |
| `castcomplete_forward` | [acolyte](animation/castcomplete_forward/acolyte.png) |
| `caststart_forward` | [bastion](animation/caststart_forward/bastion.apng), [oracle](animation/caststart_forward/oracle.png), [gladiator](animation/caststart_forward/gladiator.png) |
| `complete_forward` | [butcher](animation/complete_forward/butcher.apng) |
| `damage_forward` | [bastion](animation/damage_forward/bastion.png), [oracle](animation/damage_forward/oracle.png), [gladiator](animation/damage_forward/gladiator.png) |
| `dash_forward` | [bastion](animation/dash_forward/bastion.png), [oracle](animation/dash_forward/oracle.png), [gladiator](animation/dash_forward/gladiator.png) |
| `dead_forward` | [bastion](animation/dead_forward/bastion.png), [oracle](animation/dead_forward/oracle.png), [gladiator](animation/dead_forward/gladiator.png) |
| `idle_forward` | [bastion](animation/idle_forward/bastion.apng), [oracle](animation/idle_forward/oracle.apng), [gladiator](animation/idle_forward/gladiator.apng) |
| `mitigate_forward` | [bastion](animation/mitigate_forward/bastion.png), [oracle](animation/mitigate_forward/oracle.png), [gladiator](animation/mitigate_forward/gladiator.png) |
| `passiverelease_forward` | [bombard](animation/passiverelease_forward/bombard.apng) |
| `react_forward` | [druid](animation/react_forward/druid.png) |
| `release1_forward` | [bombard](animation/release1_forward/bombard.apng) |
| `release2_forward` | [bombard](animation/release2_forward/bombard.apng) |
| `release_forward` | [bastion](animation/release_forward/bastion.apng), [oracle](animation/release_forward/oracle.apng), [gladiator](animation/release_forward/gladiator.apng) |
| `victory_forward` | [bastion](animation/victory_forward/bastion.png), [gladiator](animation/victory_forward/gladiator.png), [butcher](animation/victory_forward/butcher.png) |
