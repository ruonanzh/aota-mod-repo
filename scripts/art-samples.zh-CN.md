# 原版美术样本

这些样本来自《天外来袭》1.0.11 的 macOS 原版游戏包，Steam 构建号 `27106769`，PCK 索引指纹 `89f19763c51f619e`。三个检查入口分别是[勇士](champions.zh-CN.md)、[卷轴](scrolls.zh-CN.md)和[星灵](zodiacs.zh-CN.md)。

常规样本按用途选取。[铁壁完整参考](#铁壁完整参考)收录全部升级项目和五张默认专属卷轴。静态图保留原始像素尺寸、透明边和色值。多帧动画使用 APNG，保留逐帧裁区、重复帧、原始时长和循环方式。单帧动画用 PNG，原始播放设置保存在清单里。

[逐文件来源与裁区](../reference/art-samples/sources.json)给出原版 `res://` 路径、绑定字段或场景、原图坐标和文件校验值。坐标按左上角 x、y、宽、高排列。动画时长为该帧的 `weight / fps` 秒。特效的前后层分别提取，游戏中另行施加的着色、镜像和屏幕位移没有烘焙进图片。

| 勇士立绘 | 卷轴图标 | 星灵立绘 |
| --- | --- | --- |
| ![铁壁](../reference/art-samples/champion-portrait/bastion_job.png) | ![烟幕](../reference/art-samples/scroll-champion/spell_smokescreen.png) | ![专注](../reference/art-samples/zodiac-portrait/summon_focus.png) |

共 174 个图像文件。下表按图像用途分组。

## 勇士、行动与升级项目

| 用途 | 样本 | 说明 |
| --- | --- | --- |
| 勇士大立绘 | [铁壁](../reference/art-samples/champion-portrait/bastion_job.png)、[先知](../reference/art-samples/champion-portrait/oracle_job.png)、[角斗士](../reference/art-samples/champion-portrait/gladiator_job.png) | 172 × 212 像素 |
| 勇士头像（48 × 48） | [铁壁](../reference/art-samples/champion-face/bastion_job.png)、[先知](../reference/art-samples/champion-face/oracle_job.png)、[角斗士](../reference/art-samples/champion-face/gladiator_job.png) | 48 × 48 像素 |
| 勇士小图标（16 × 16） | [铁壁](../reference/art-samples/champion-small/bastion_job.png)、[先知](../reference/art-samples/champion-small/oracle_job.png)、[角斗士](../reference/art-samples/champion-small/gladiator_job.png) | 16 × 16 像素 |
| 勇士基础行动图标 | [意志之力](../reference/art-samples/champion-move/skill_bastion_skill.png)、[吟咒](../reference/art-samples/champion-move/skill_oracle_skill.png)、[蓄势猛击](../reference/art-samples/champion-move/skill_gladiator_skill.png) | 48 × 48 像素 |
| 替换行动图标 | [意志之力+](../reference/art-samples/champion-replacement-move/skill_bastion_skill_shieldmaster.png)、[吟咒+](../reference/art-samples/champion-replacement-move/skill_oracle_skill_prophecy.png)、[蓄势猛击+](../reference/art-samples/champion-replacement-move/skill_gladiator_skill_calisthenics.png) | 选取三个升级后的行动，与各自基础行动复用裁区。 |
| 队长升级项目图标 | [骑士精神](../reference/art-samples/upgrade-leader/chivalry.png)、[窥见未来](../reference/art-samples/upgrade-leader/future_sight.png)、[战吼](../reference/art-samples/upgrade-leader/warcry.png) | 24 × 24 像素 |
| 个人升级项目图标 | [绿洲水晶](../reference/art-samples/upgrade-solo/oasis_crystal.png)、[捕梦](../reference/art-samples/upgrade-solo/dreamcatcher.png)、[回旋飞斧](../reference/art-samples/upgrade-solo/axe_boomerang.png) | 24 × 24 像素 |
| 搭档升级项目图标 | [共鸣符文](../reference/art-samples/upgrade-pair/rune_of_resonance.png)、[问卜](../reference/art-samples/upgrade-pair/consultation.png)、[灵巧身法](../reference/art-samples/upgrade-pair/acrobatics.png) | 24 × 24 像素 |
| 定位头像（48 × 48） | [骑士](../reference/art-samples/role-icon_48x48/knight_role.png)、[法师](../reference/art-samples/role-icon_48x48/mage_role.png)、[盗贼](../reference/art-samples/role-icon_48x48/rogue_role.png) | 48 × 48 像素 |
| 定位标识（16 × 16） | [骑士](../reference/art-samples/role-icon_16x16/knight_role.png)、[法师](../reference/art-samples/role-icon_16x16/mage_role.png)、[盗贼](../reference/art-samples/role-icon_16x16/rogue_role.png) | 16 × 16、15 × 16 像素 |
| 定位标识（12 × 12） | [骑士](../reference/art-samples/role-icon_12x12/knight_role.png)、[法师](../reference/art-samples/role-icon_12x12/mage_role.png)、[盗贼](../reference/art-samples/role-icon_12x12/rogue_role.png) | 12 × 12 像素 |
| 战斗精灵整张图集 | [铁壁](../reference/art-samples/champion-spritesheet/bastion.png)、[先知](../reference/art-samples/champion-spritesheet/oracle.png)、[角斗士](../reference/art-samples/champion-spritesheet/gladiator.png) | 1232 × 48、1296 × 80、2320 × 56 像素 |
| 勇士脚下阴影 | [铁壁](../reference/art-samples/champion-shadow/shadow_big.png)、[侍祭](../reference/art-samples/champion-shadow/shadow_small.png) | 12 名勇士实际只引用大小两张阴影图。 |
| 过场插画 | [铁壁 · 1](../reference/art-samples/cutscene-panel/bastion_start_cutscene_panel_1.png)、[铁壁 · 2](../reference/art-samples/cutscene-panel/bastion_start_cutscene_panel_2.png)、[铁壁 · 3](../reference/art-samples/cutscene-panel/bastion_start_cutscene_panel_3.png) | 铁壁过场资源中的三张插画；完整版开场配置未绑定。 |
| 勇士目录附加动画图集 | [建筑师](../reference/art-samples/extra-champion-sheets/architect_away_sheet.png)、[炮手](../reference/art-samples/extra-champion-sheets/bombard_forward_casting_sheet.png)、[德鲁伊](../reference/art-samples/extra-champion-sheets/druid_away_sheet.png) | 432 × 144、384 × 48、896 × 224 像素 |
| 附加共用勇士图集 | [勇士胜利姿态图集](../reference/art-samples/extra-champion-atlas/champion_victory_sheet.png)、[包内 80 像素行动图集](../reference/art-samples/extra-champion-atlas/skill_icons_80px.png)、[旧勇士头像图集](../reference/art-samples/extra-champion-atlas/champion_portraits.png) | 旧头像图集仍有定位资源引用，其余两张的使用状态见勇士文档。 |

## 铁壁完整参考

升级图标为 24 × 24 像素，全图不透明。默认卷轴图标为 48 × 48 像素，四角透明。
调用 `generate_2d_asset` 时，将[来源清单](../reference/art-samples/sources.json)里的 `resource_id` 传给 `reference`。
守护+与守护使用同一裁区，可选用守护样本。

| 用途 | 原版图标 |
| --- | --- |
| 基础行动 | [意志之力](../reference/art-samples/champion-move/skill_bastion_skill.png) |
| 队长升级 | [骑士精神](../reference/art-samples/upgrade-leader/chivalry.png) |
| 个人升级 | [绿洲水晶](../reference/art-samples/upgrade-solo/oasis_crystal.png)、[援手](../reference/art-samples/upgrade-solo/helping_hand.png)、[庇护](../reference/art-samples/upgrade-solo/cover.png)、[屏障爆裂](../reference/art-samples/upgrade-solo/barrier_burst.png)、[静电护盾](../reference/art-samples/upgrade-solo/static_shield.png) |
| 个人升级 | [列阵](../reference/art-samples/upgrade-solo/formation.png)、[泰坦之力](../reference/art-samples/upgrade-solo/titanic_strength.png)、[投掷盾牌](../reference/art-samples/upgrade-solo/shield_toss.png)、[盾术大师](../reference/art-samples/upgrade-solo/shieldmaster.png)、[曙光之镜](../reference/art-samples/upgrade-solo/dawn_mirror.png) |
| 搭档升级 | [共鸣符文](../reference/art-samples/upgrade-pair/rune_of_resonance.png)、[冥想](../reference/art-samples/upgrade-pair/meditation.png)、[战地纪念碑](../reference/art-samples/upgrade-pair/battlefield_memorial.png)、[守夜](../reference/art-samples/upgrade-pair/night_watch.png) |
| 搭档升级 | [秘银锁甲](../reference/art-samples/upgrade-pair/mithril_mail.png)、[驱散](../reference/art-samples/upgrade-pair/dispel.png)、[压垮](../reference/art-samples/upgrade-pair/crumple.png)、[符文战锤](../reference/art-samples/upgrade-pair/runic_hammer.png) |
| 默认专属卷轴 | [守护](../reference/art-samples/scroll-champion/spell_guard.png)、[镇定](../reference/art-samples/scroll-champion/spell_calm.png)、[鼓舞](../reference/art-samples/scroll-champion/spell_inspire.png)、[奋勇再战](../reference/art-samples/scroll-champion/spell_heroize.png)、[神盾](../reference/art-samples/scroll-champion/spell_aegis.png) |

## 卷轴

| 用途 | 样本 | 说明 |
| --- | --- | --- |
| 勇士默认卷轴图标 | [烟幕](../reference/art-samples/scroll-champion/spell_smokescreen.png)、[全军突进](../reference/art-samples/scroll-champion/spell_rush.png)、[地震](../reference/art-samples/scroll-champion/spell_earthquake.png) | 48 × 48 像素 |
| 勇士条件卷轴图标 | [狩猎](../reference/art-samples/scroll-conditional/spell_hunt.png)、[引爆+](../reference/art-samples/scroll-conditional/spell_detonate_2.png)、[白风](../reference/art-samples/scroll-conditional/spell_white_wind.png) | 48 × 48 像素 |
| 公共卷轴图标 | [英雄试炼](../reference/art-samples/scroll-common/spell_challenge_1.png)、[黑暗交易](../reference/art-samples/scroll-common/spell_challenge_2.png)、[献祭](../reference/art-samples/scroll-common/spell_sacrifice_1.png) | 48 × 48 像素 |
| 卷轴等级徽记 | [1级](../reference/art-samples/scroll-level/level_1.png)、[3级](../reference/art-samples/scroll-level/level_3.png)、[5级](../reference/art-samples/scroll-level/level_5.png) | 8 × 10、12 × 10 像素 |
| 卷轴按钮等级背景 | [卷轴按钮等级背景 · 0,0](../reference/art-samples/scroll-level-back/0-0-54-54.png)、[卷轴按钮等级背景 · 54,0](../reference/art-samples/scroll-level-back/54-0-54-54.png)、[卷轴按钮等级背景 · 108,0](../reference/art-samples/scroll-level-back/108-0-54-54.png) | 54 × 54 像素 |
| 卷轴相关界面纹理 | [卷轴卡面](../reference/art-samples/scroll-interface/scroll_card.png)、[卷轴边框](../reference/art-samples/scroll-interface/spell_border.png)、[卷轴奖励背景图集](../reference/art-samples/scroll-interface/spell_reward_background_sheet.png) | 460 × 115、640 × 360、220 × 172 像素 |
| 卷轴奖励背景裁区 | [卷轴奖励背景 · 0,0](../reference/art-samples/scroll-reward-frame/0-0-132-86.png)、[卷轴奖励背景 · 0,86](../reference/art-samples/scroll-reward-frame/0-86-132-86.png)、[卷轴奖励背景 · 132,0](../reference/art-samples/scroll-reward-frame/132-0-88-86.png) | 132 × 86、88 × 86 像素 |

## 星灵与共用界面

| 用途 | 样本 | 说明 |
| --- | --- | --- |
| 星灵立绘 | [专注](../reference/art-samples/zodiac-portrait/summon_focus.png)、[优雅](../reference/art-samples/zodiac-portrait/summon_grace.png)、[贪婪](../reference/art-samples/zodiac-portrait/summon_greed.png) | 100 × 128、102 × 128、88 × 111 像素 |
| 星灵小标识 | [专注](../reference/art-samples/zodiac-symbol/summon_focus.png)、[优雅](../reference/art-samples/zodiac-symbol/summon_grace.png)、[贪婪](../reference/art-samples/zodiac-symbol/summon_greed.png) | 16 × 16 像素 |
| 星灵行动图标 | [天穹之矛](../reference/art-samples/zodiac-move/skill_heavens_spear.png)、[集束炸弹](../reference/art-samples/zodiac-move/skill_cluster_bomb.png)、[撼地](../reference/art-samples/zodiac-move/skill_earthshaker.png) | 48 × 48 像素 |
| 星灵后层光环单帧 | [星灵施放后层光环 · 0,0](../reference/art-samples/zodiac-aura-frame/0-0-80-100.png)、[星灵施放后层光环 · 80,0](../reference/art-samples/zodiac-aura-frame/80-0-80-100.png)、[星灵施放后层光环 · 160,0](../reference/art-samples/zodiac-aura-frame/160-0-80-100.png) | 80 × 100 像素 |
| 星灵后层光环完整动画 | [星灵施放后层光环](../reference/art-samples/zodiac-aura-loop/loop-back.apng) | 施放与奖励共用一个后层循环；前层只含空帧。 |
| 星灵粒子单帧 | [星灵粒子 · 28,0](../reference/art-samples/zodiac-particle/28-0-7-7.png)、[星灵粒子 · 0,0](../reference/art-samples/zodiac-particle/0-0-7-7.png)、[星灵粒子 · 7,0](../reference/art-samples/zodiac-particle/7-0-7-7.png) | 7 × 7 像素 |
| 星灵奖励标题 | [星灵奖励标题](../reference/art-samples/reward-banner/0-120-222-60.png) | 奖励和解锁两个场景引用同一个裁区。 |
| 图鉴行动按钮边框 | [图鉴行动按钮 · 216,54](../reference/art-samples/hud-frame/216-54-54-54.png)、[图鉴行动按钮 · 270,54](../reference/art-samples/hud-frame/270-54-54-54.png)、[图鉴行动按钮 · 162,54](../reference/art-samples/hud-frame/162-54-54-54.png) | 54 × 54 像素 |
| 图鉴锁定叠图 | [图鉴行动按钮 · 64,64](../reference/art-samples/hud-lock/64-64-32-32.png)、[图鉴行动按钮 · 64,16](../reference/art-samples/hud-lock/64-16-32-32.png)、[星灵图鉴 · 176,32](../reference/art-samples/hud-lock/176-32-16-16.png) | 32 × 32、16 × 16 像素 |
| 星灵相关界面纹理 | [星灵行动卡面](../reference/art-samples/zodiac-interface/summon_card_central.png)、[星灵边框](../reference/art-samples/zodiac-interface/summon_border.png)、[星灵奖励地块](../reference/art-samples/zodiac-interface/summon_reward_tile_sheet.png) | 460 × 94、640 × 360 像素 |
| 包内星灵界面纹理（显示位置未确认） | [世界地图图标背景](../reference/art-samples/extra-zodiac-ui/summon_icon_background.png)、[侧面卡片](../reference/art-samples/extra-zodiac-ui/side_card_summon.png)、[奖励页头背景](../reference/art-samples/extra-zodiac-ui/summon_reward_header_background.png) | 24 × 24、461 × 96、320 × 90 像素 |

## 行动、卷轴与星灵的特效

| 用途 | 样本 | 说明 |
| --- | --- | --- |
| 勇士行动前景特效 | [蓄势猛击](../reference/art-samples/champion-move-vfx/skill_gladiator_skill.apng)、[寒冰弹射](../reference/art-samples/champion-move-vfx/skill_hunter_skill.apng)、[配额](../reference/art-samples/champion-move-vfx/skill_architect_skill.apng) | 120 × 120、120 × 100、96 × 112 像素（单帧画布） |
| 卷轴前景特效 | [地震](../reference/art-samples/scroll-vfx/spell_earthquake.apng)、[寒意](../reference/art-samples/scroll-vfx/spell_chill.apng)、[引爆](../reference/art-samples/scroll-vfx/spell_detonate.apng) | 120 × 120、96 × 112、96 × 96 像素（单帧画布） |
| 星灵行动前景特效 | [天穹之矛](../reference/art-samples/zodiac-move-vfx/skill_heavens_spear.apng)、[顿悟](../reference/art-samples/zodiac-move-vfx/skill_epiphany.apng)、[审判](../reference/art-samples/zodiac-move-vfx/skill_judgement.apng) | 92 × 360、96 × 112、100 × 100 像素（单帧画布） |
| 战斗特效后层动画 | [蓄势猛击](../reference/art-samples/vfx-rear-layer/gladiator.apng)、[绽放](../reference/art-samples/vfx-rear-layer/druid.apng)、[配额](../reference/art-samples/vfx-rear-layer/architect.apng) | 120 × 120、96 × 80、96 × 112 像素（单帧画布） |
| 战斗特效原图集 | [蓄势猛击](../reference/art-samples/vfx-spritesheet/gladiator.png)、[绽放](../reference/art-samples/vfx-spritesheet/druid.png)、[配额](../reference/art-samples/vfx-spritesheet/architect.png) | 三张特效后层原始图集，与上行按时长播放的版本对照。 |

## 勇士战斗动画（按原版片段名）

| 用途 | 样本 | 说明 |
| --- | --- | --- |
| `aim_forward` | [铁壁](../reference/art-samples/animation/aim_forward/bastion.png) | 本构建只有这一名勇士的场景含此片段。 |
| `aimcancel_forward` | [铁壁](../reference/art-samples/animation/aimcancel_forward/bastion.png) | 本构建只有这一名勇士的场景含此片段。 |
| `aimstart_forward` | [铁壁](../reference/art-samples/animation/aimstart_forward/bastion.apng) | 本构建只有这一名勇士的场景含此片段。 |
| `cast_cancel_forward` | [屠户](../reference/art-samples/animation/cast_cancel_forward/butcher.png) | 本构建只有这一名勇士的场景含此片段。 |
| `cast_forward` | [铁壁](../reference/art-samples/animation/cast_forward/bastion.apng)、[先知](../reference/art-samples/animation/cast_forward/oracle.apng)、[角斗士](../reference/art-samples/animation/cast_forward/gladiator.apng) | 56 × 48、48 × 80、80 × 56 像素（单帧画布） |
| `cast_start_forward` | [屠户](../reference/art-samples/animation/cast_start_forward/butcher.png) | 本构建只有这一名勇士的场景含此片段。 |
| `castcancel_forward` | [铁壁](../reference/art-samples/animation/castcancel_forward/bastion.png)、[先知](../reference/art-samples/animation/castcancel_forward/oracle.png)、[角斗士](../reference/art-samples/animation/castcancel_forward/gladiator.png) | 56 × 48、48 × 80、80 × 56 像素（单帧画布） |
| `castcomplete_forward` | [侍祭](../reference/art-samples/animation/castcomplete_forward/acolyte.png) | 本构建只有这一名勇士的场景含此片段。 |
| `caststart_forward` | [铁壁](../reference/art-samples/animation/caststart_forward/bastion.apng)、[先知](../reference/art-samples/animation/caststart_forward/oracle.png)、[角斗士](../reference/art-samples/animation/caststart_forward/gladiator.png) | 56 × 48、48 × 80、80 × 56 像素（单帧画布） |
| `complete_forward` | [屠户](../reference/art-samples/animation/complete_forward/butcher.apng) | 本构建只有这一名勇士的场景含此片段。 |
| `damage_forward` | [铁壁](../reference/art-samples/animation/damage_forward/bastion.png)、[先知](../reference/art-samples/animation/damage_forward/oracle.png)、[角斗士](../reference/art-samples/animation/damage_forward/gladiator.png) | 56 × 48、48 × 80、80 × 56 像素（单帧画布） |
| `dash_forward` | [铁壁](../reference/art-samples/animation/dash_forward/bastion.png)、[先知](../reference/art-samples/animation/dash_forward/oracle.png)、[角斗士](../reference/art-samples/animation/dash_forward/gladiator.png) | 56 × 48、48 × 80、80 × 56 像素（单帧画布） |
| `dead_forward` | [铁壁](../reference/art-samples/animation/dead_forward/bastion.png)、[先知](../reference/art-samples/animation/dead_forward/oracle.png)、[角斗士](../reference/art-samples/animation/dead_forward/gladiator.png) | 56 × 48、48 × 80、80 × 56 像素（单帧画布） |
| `idle_forward` | [铁壁](../reference/art-samples/animation/idle_forward/bastion.apng)、[先知](../reference/art-samples/animation/idle_forward/oracle.apng)、[角斗士](../reference/art-samples/animation/idle_forward/gladiator.apng) | 56 × 48、48 × 80、80 × 56 像素（单帧画布） |
| `mitigate_forward` | [铁壁](../reference/art-samples/animation/mitigate_forward/bastion.png)、[先知](../reference/art-samples/animation/mitigate_forward/oracle.png)、[角斗士](../reference/art-samples/animation/mitigate_forward/gladiator.png) | 56 × 48、48 × 80、80 × 56 像素（单帧画布） |
| `passiverelease_forward` | [炮手](../reference/art-samples/animation/passiverelease_forward/bombard.apng) | 本构建只有这一名勇士的场景含此片段。 |
| `react_forward` | [德鲁伊](../reference/art-samples/animation/react_forward/druid.png) | 本构建只有这一名勇士的场景含此片段。 |
| `release1_forward` | [炮手](../reference/art-samples/animation/release1_forward/bombard.apng) | 本构建只有这一名勇士的场景含此片段。 |
| `release2_forward` | [炮手](../reference/art-samples/animation/release2_forward/bombard.apng) | 本构建只有这一名勇士的场景含此片段。 |
| `release_forward` | [铁壁](../reference/art-samples/animation/release_forward/bastion.apng)、[先知](../reference/art-samples/animation/release_forward/oracle.apng)、[角斗士](../reference/art-samples/animation/release_forward/gladiator.apng) | 56 × 48、48 × 80、80 × 56 像素（单帧画布） |
| `victory_forward` | [铁壁](../reference/art-samples/animation/victory_forward/bastion.png)、[角斗士](../reference/art-samples/animation/victory_forward/gladiator.png)、[屠户](../reference/art-samples/animation/victory_forward/butcher.png) | 56 × 48、80 × 56、96 × 104 像素（单帧画布） |
