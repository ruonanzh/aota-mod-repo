# 星灵与星灵行动

[英文原文](../docs/zodiacs.md) · [原版美术样本](art-samples.zh-CN.md)

## 范围与证据

本文依据《天外来袭》macOS 版 1.0.11，Steam 应用 `3991790`，构建 `27106769`，Godot `4.7.0`，PCK 索引指纹 `89f19763c51f619e`。
本次核查清点了原版资源，并解码了本机安装的贴图数据。
脚本引用采用从编译后的 GDScript 还原的行号。

游戏简中词库将 Zodiac 译为「星灵」，将 Zodiac Move 译为「星灵行动」。
Astral 的简中名称是「天外之族」。天外之族与仆从是不同的敌方单位类别。
参见 `res://localization/zh.po` 和 `res://content/keywords/{summon,summon_move,astral}.tres`。

## 星灵名录与定位限制

原版有 **12 个星灵和 78 个星灵行动**。全部 78 个行动都继承 `is_real = true`。
骑士、法师和盗贼各有 26 个星灵行动。
优雅和荣耀各为每种定位提供 3 个行动。其余 10 个星灵各为每种定位提供 2 个行动。
每个星灵有 3 个需要成就解锁的行动，每种定位各 1 个。另外 42 个行动资源没有成就门槛。
此构建的 12 个星灵资源均未设置成就门槛。

每名勇士有 1 个标志星灵行动。队长开局时会装备自己的标志星灵行动。
奖励中的行动通过 `GameSkill.summon` 关联到所属星灵。领取者的定位必须与 `GameSkill.role_restriction` 一致。

| 星灵 | 对应的勇士 | 标志星灵行动 | 骑士 | 法师 | 盗贼 | 合计 |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 专注 | 术士 | 天穹之矛 | 2 | 2 | 2 | 6 |
| 优雅 | 德鲁伊 | 位面转移 | 3 | 3 | 3 | 9 |
| 贪婪 | 暴君 | 虹吸 | 2 | 2 | 2 | 6 |
| 荣耀 | 铁壁 | 眩目光束 | 3 | 3 | 3 | 9 |
| 发明 | 炮手 | 集束炸弹 | 2 | 2 | 2 | 6 |
| 记忆 | 侍祭 | 开启界门 | 2 | 2 | 2 | 6 |
| 威能 | 角斗士 | 撼地 | 2 | 2 | 2 | 6 |
| 孤寂 | 屠户 | 命运锁链 | 2 | 2 | 2 | 6 |
| 怨恨 | 猎手 | 追击 | 2 | 2 | 2 | 6 |
| 远见 | 先知 | 时间循环 | 2 | 2 | 2 | 6 |
| 才智 | 建筑师 | 顿悟 | 2 | 2 | 2 | 6 |
| 震怒 | 圣殿骑士 | 审判 | 2 | 2 | 2 | 6 |

星灵名录来自 `res://content/summons/<zodiac>/<zodiac>.tres` 及其子目录中的星灵行动资源。
勇士通过 `res://content/champions/<champion>/<champion>_job.tres` 中的 `signature_summon_skill` 关联标志星灵行动。
另见 `res://src/GameData.gd:199–204,311–348` 和 `res://src/game_state/GameState_SelectingTeamMembers.gd:108–116`。

## 如何获得和使用星灵行动

- 一场战斗获胜且没有下一场战斗时，游戏会标记星灵奖励。赢得整局游戏的最终战斗后，游戏会跳过营地。参见 `res://src/battle_state/BattleState_ViewingVictory.gd:101,277–288,441–531`。
- 奖励优先给装备星灵行动最少的勇士。全队装备数量相同且设有队长时，队长优先。
- 奖励按领取者的定位，以及星灵和行动各自的解锁状态筛选。候选星灵数量足够时，优先提供队伍尚未拥有的星灵。
- 玩家从候选项中选择 1 个行动。游戏将其加入领取者的 `equipped_summon_skills`。
- 星灵行动与勇士的基础行动（或替换行动）并列显示，可切换使用。参见 `res://src/unit/UnitChampion.gd:3–12`。
- 星灵行动默认每场战斗可用 1 次。设为可重复的星灵行动可以在勇士能行动时再次使用。
- 解锁监听器检查队伍在赢得一局游戏时，是否装备了该星灵的任意行动。参见 `res://content/summons/AchievementListener_SummonSkillUnlocks.gd:3–10`。

### 行为字段

星灵行动使用 `GameSkill`。非空的 `summon` 引用指向所属星灵。
行动的实际效果由逻辑脚本和模板决定。

| 示例 | 已核对的行为 |
| --- | --- |
| 裂天 | 对仆从以外的目标造成伤害。 |
| 位面转移 | 将勇士传送到空格，并按相邻单位调整伤害。 |
| 片刻安宁 | 对施放者施加「保护」。施放后不会消耗勇士的基础行动或替换行动。 |
| 开启界门 | 对目标造成伤害，并按目标数量为宿主注入生命。 |
| 太阳之刃 | 伤害随队伍装备的升级项目数量变化。 |
| 时间循环 | 通过 `Skill_CopyPrevious` 重复上一次行动。 |

要核对目标选择、移动和效果，请查看下方对应的行动资源及其 `logic_script`。

| 字段 | 此构建中的用法 |
| --- | --- |
| `is_free_to_cast` | 13 个行动开启此选项。施放后不会消耗勇士的基础行动或替换行动。 |
| `is_repeatable` | 光速、虚无和自我祝圣开启此选项。 |
| `can_path_through_obstacles` | 6 个行动开启此选项。目标选择状态将该标记传给寻路逻辑。 |

参见 `res://src/game_data/GameSkill.gd:4–16`、`res://src/unit/Skill.gd:43–45,86–99` 和 `res://src/battle_state/BattleState_PlayerSkillTargeting.gd:392–397`。
另见 `res://src/command/Command_ExecuteSkill.gd:31–39`。

## 星灵行动目录

行动资源的路径为 `res://content/summons/<zodiac>/<move>/<move>.tres`。
表中列出不含扩展名的资源文件名。准确的脚本路径见对应资源的 `logic_script`。
**赢得一局**表示行动关联了所属星灵的 `<zodiac>_unlocks.tres`。**无门槛**表示行动没有成就引用。
图标坐标是裁切区域在 `res://assets/icons/skill_button_icons.png` 中的左上角坐标。每个裁切区域为 48×48 像素。
特效列按主序列、次序列的顺序列出不含扩展名的资源名。对应目录见可选特效表。

### 专注

| 星灵行动 | 定位 | 解锁条件 | 资源文件名 | 图标 x,y | 特效序列资源名 |
| --- | --- | --- | --- | --- | --- |
| 裂天 | 骑士 | 无门槛 | `sky_splitter` | `48,240` | `sky_laser` |
| 太阳之刃 | 骑士 | 赢得一局 | `solar_blade` | `240,240` | `sky_laser` |
| 天穹之矛 | 法师 | 无门槛 | `heavens_spear` | `0,240` | `ribbon_beam_sfx`, `sky_laser` |
| 介入 | 法师 | 赢得一局 | `intercession` | `96,240` | `thin_lightning_bolt`, `sky_laser` |
| 风暴盘绕 | 盗贼 | 无门槛 | `tempest_coil` | `144,240` | `thin_lightning_bolt`, `sky_laser` |
| 龙卷风 | 盗贼 | 赢得一局 | `twister` | `192,240` | `thin_lightning_bolt`, `sky_laser` |

### 优雅

| 星灵行动 | 定位 | 解锁条件 | 资源文件名 | 图标 x,y | 特效序列资源名 |
| --- | --- | --- | --- | --- | --- |
| 光速 | 骑士 | 赢得一局 | `lightspeed` | `96,288` | `fireball_yellow_sfx` |
| 极性反转 | 骑士 | 无门槛 | `reverse_polarity` | `240,288` | `fireball_yellow_sfx` |
| 涡旋点 | 骑士 | 无门槛 | `vortex_point` | `144,288` | `fireball_yellow_sfx` |
| 闪现突袭 | 法师 | 赢得一局 | `blink_strike` | `0,288` | `fireball_yellow_sfx` |
| 完美形态 | 法师 | 无门槛 | `perfect_form` | `432,288` | 无 |
| 位面转移 | 法师 | 无门槛 | `plane_shift` | `192,288` | `fireball_yellow_sfx` |
| 分身 | 盗贼 | 赢得一局 | `doppelganger` | `336,288` | `fireball_yellow_sfx` |
| 滑翔 | 盗贼 | 无门槛 | `glide` | `384,288` | 无 |
| 相位跃迁 | 盗贼 | 无门槛 | `phase_leap` | `48,288` | `fireball_yellow_sfx` |

### 贪婪

| 星灵行动 | 定位 | 解锁条件 | 资源文件名 | 图标 x,y | 特效序列资源名 |
| --- | --- | --- | --- | --- | --- |
| 畸形生长 | 骑士 | 赢得一局 | `aberrant_growth` | `144,96` | `cult_burst` |
| 虹吸 | 骑士 | 无门槛 | `siphon` | `96,96` | `red_dagger` |
| 鲜血仪式 | 法师 | 无门槛 | `blood_rite` | `48,96` | `red_dagger`, `absorb_green` |
| 通吃 | 法师 | 赢得一局 | `totality` | `192,96` | `drain_black` |
| 嗜血 | 盗贼 | 无门槛 | `bloodlust` | `0,96` | `red_dagger`, `absorb_green` |
| 均衡 | 盗贼 | 赢得一局 | `equalize` | `240,96` | 无 |

### 荣耀

| 星灵行动 | 定位 | 解锁条件 | 资源文件名 | 图标 x,y | 特效序列资源名 |
| --- | --- | --- | --- | --- | --- |
| 眩目光束 | 骑士 | 无门槛 | `blinding_light` | `192,48` | `pulse_white_vfx` |
| 救援 | 骑士 | 无门槛 | `rescue` | `336,48` | `pulse_white_vfx` |
| 庇护所 | 骑士 | 赢得一局 | `sanctuary` | `0,48` | `pulse_white_vfx` |
| 死而复生 | 法师 | 赢得一局 | `born_again` | `432,48` | `pulse_white_vfx` |
| 希望重现 | 法师 | 无门槛 | `hopes_return` | `144,48` | `pulse_white_vfx` |
| 片刻安宁 | 法师 | 无门槛 | `moment_of_peace` | `48,48` | `wind_white_vfx` |
| 慈悲与怒火 | 盗贼 | 无门槛 | `mercy_and_fury` | `96,48` | `pulse_white_vfx` |
| 英勇俯冲 | 盗贼 | 无门槛 | `valiant_dive` | `384,48` | 无 |
| 神奇护盾 | 盗贼 | 赢得一局 | `wonder_guard` | `240,48` | `pulse_white_vfx` |

### 发明

| 星灵行动 | 定位 | 解锁条件 | 资源文件名 | 图标 x,y | 特效序列资源名 |
| --- | --- | --- | --- | --- | --- |
| 集束炸弹 | 骑士 | 无门槛 | `cluster_bomb` | `0,528` | 无 |
| 钢铁身躯 | 骑士 | 赢得一局 | `iron_body` | `48,528` | `explosion_sfx`, `earth_impact` |
| 地脉术 | 法师 | 无门槛 | `geomancy` | `96,528` | `explosion_sfx` |
| 就地取材 | 法师 | 赢得一局 | `motherlode` | `144,528` | 无 |
| 物尽其用 | 盗贼 | 无门槛 | `capitalize` | `192,528` | `explosion_sfx` |
| 地形改造 | 盗贼 | 赢得一局 | `terraform` | `240,528` | `explosion_sfx` |

### 记忆

| 星灵行动 | 定位 | 解锁条件 | 资源文件名 | 图标 x,y | 特效序列资源名 |
| --- | --- | --- | --- | --- | --- |
| 虚无 | 骑士 | 赢得一局 | `nothingness` | `0,336` | `drain_black` |
| 生命转移 | 骑士 | 无门槛 | `osmosis` | `48,336` | 无 |
| 开启界门 | 法师 | 无门槛 | `open_the_gate` | `96,336` | 无 |
| 夺命塑形 | 法师 | 赢得一局 | `transfigure` | `144,336` | `drain_black` |
| 异界召唤 | 盗贼 | 无门槛 | `invitation_beyond` | `192,336` | 无 |
| 虚空联结 | 盗贼 | 赢得一局 | `void_link` | `240,336` | 无 |

### 威能

| 星灵行动 | 定位 | 解锁条件 | 资源文件名 | 图标 x,y | 特效序列资源名 |
| --- | --- | --- | --- | --- | --- |
| 压制 | 骑士 | 无门槛 | `overwhelm` | `0,144` | `earth_impact` |
| 苍翠突袭 | 骑士 | 赢得一局 | `verdant_blitz` | `48,144` | `earth_impact` |
| 生命循环 | 法师 | 赢得一局 | `circle_of_life` | `144,144` | `vines_thick` |
| 蔓生 | 法师 | 无门槛 | `overgrowth` | `96,144` | `vines_thick` |
| 撼地 | 盗贼 | 无门槛 | `earthshaker` | `192,144` | `earth_impact` |
| 奔踏 | 盗贼 | 赢得一局 | `stampede` | `240,144` | `earth_impact` |

### 孤寂

| 星灵行动 | 定位 | 解锁条件 | 资源文件名 | 图标 x,y | 特效序列资源名 |
| --- | --- | --- | --- | --- | --- |
| 考验 | 骑士 | 赢得一局 | `gauntlet` | `48,192` | `pulse_white_vfx` |
| 无声召唤 | 骑士 | 无门槛 | `silent_call` | `0,192` | `pulse_white_vfx` |
| 淘汰弱者 | 法师 | 赢得一局 | `cull_the_weak` | `240,192` | `pulse_white_vfx`, `drain_black` |
| 厄运 | 法师 | 无门槛 | `doom` | `192,192` | `drain_black`, `fireball_grey_sfx` |
| 死亡回响 | 盗贼 | 赢得一局 | `deaths_echo` | `96,192` | `pulse_white_vfx`, `fireball_grey_sfx` |
| 命运锁链 | 盗贼 | 无门槛 | `destiny_chain` | `144,192` | `pulse_white_vfx` |

### 怨恨

| 星灵行动 | 定位 | 解锁条件 | 资源文件名 | 图标 x,y | 特效序列资源名 |
| --- | --- | --- | --- | --- | --- |
| 利爪闪击 | 骑士 | 无门槛 | `flash_of_talons` | `0,480` | 无 |
| 尾随 | 骑士 | 赢得一局 | `stalk` | `48,480` | 无 |
| 翼刃 | 法师 | 赢得一局 | `razor_wing` | `96,480` | 无 |
| 磨砺 | 法师 | 无门槛 | `sharpen` | `144,480` | 无 |
| 猛扑 | 盗贼 | 赢得一局 | `predator_rush` | `192,480` | 无 |
| 追击 | 盗贼 | 无门槛 | `pursuit` | `240,480` | 无 |

### 远见

| 星灵行动 | 定位 | 解锁条件 | 资源文件名 | 图标 x,y | 特效序列资源名 |
| --- | --- | --- | --- | --- | --- |
| 魔能裂隙 | 骑士 | 赢得一局 | `mana_rift` | `0,384` | `pulse_white_vfx` |
| 碎步 | 骑士 | 无门槛 | `stutter_step` | `48,384` | 无 |
| 卷轴复刻 | 法师 | 赢得一局 | `duplicate` | `96,384` | `pulse_white_vfx` |
| 时间循环 | 法师 | 无门槛 | `time_loop` | `144,384` | 无 |
| 转生 | 盗贼 | 赢得一局 | `reincarnate` | `192,384` | 无 |
| 时间折返 | 盗贼 | 无门槛 | `temporal_shunt` | `240,384` | `drain_black` |

### 才智

| 星灵行动 | 定位 | 解锁条件 | 资源文件名 | 图标 x,y | 特效序列资源名 |
| --- | --- | --- | --- | --- | --- |
| 借势破局 | 骑士 | 赢得一局 | `breakthrough` | `0,576` | `cage_sfx` |
| 实战研习 | 骑士 | 无门槛 | `combat_study` | `48,576` | `cage_sfx` |
| 秘卷 | 法师 | 无门槛 | `esoterica` | `96,576` | `cage_sfx` |
| 留一手 | 法师 | 赢得一局 | `gambit` | `144,576` | 无 |
| 顿悟 | 盗贼 | 无门槛 | `epiphany` | `192,576` | `cage_sfx` |
| 偷梁换柱 | 盗贼 | 赢得一局 | `sleight_of_hand` | `240,576` | `cage_sfx` |

### 震怒

| 星灵行动 | 定位 | 解锁条件 | 资源文件名 | 图标 x,y | 特效序列资源名 |
| --- | --- | --- | --- | --- | --- |
| 审判 | 骑士 | 无门槛 | `judgement` | `0,432` | `fireball_red_sfx` |
| 殉道 | 骑士 | 赢得一局 | `martyrdom` | `48,432` | 无 |
| 虔心如火 | 法师 | 赢得一局 | `burning_devotion` | `96,432` | `fireball_red_sfx` |
| 鞭笞 | 法师 | 无门槛 | `flagellation` | `144,432` | `fireball_red_sfx` |
| 自我祝圣 | 盗贼 | 赢得一局 | `consecrate_self` | `192,432` | `fireball_red_sfx` |
| 圣焰 | 盗贼 | 无门槛 | `sacred_flame` | `240,432` | 无 |

## 美术与音频

### 贴图字段

原版星灵立绘、符号和星灵行动图标的 alpha 值均只有 0 或 255。
这些数据来自解码后的像素。游戏中淡入淡出的透明度由运行时另行控制。
可见像素边界使用裁切区域内的相对坐标，起止坐标均包含在边界内。

| 字段 | 原版规格与形状 | 显示位置 |
| --- | --- | --- |
| `GameSummon.icon_large` | 不规则的像素画剪影。裁切宽度为 88–102 像素，高度为 100–128 像素。12 个裁切区域的 48 个角均为透明。 | 图鉴、奖励揭晓、解锁浮层和施放登场动画。 |
| `GameSummon.icon_16x16` | 16×16 像素的符号。可见像素延伸到裁切区域的四条边，仍有 20–102 个透明像素。部分符号触及角点。 | 图鉴标签页、说明卡、行动面板和获得行动时的弹出提示。 |
| `GameSkill.icon_48x48` | 48×48 像素的图标。图形大致呈圆形，边缘透明，部分图案有突出部分。四角均为透明。 | 战斗行动界面、图鉴、地区奖励选项和解锁浮层。 |

78 个行动图标的每个裁切区域有 1,141–1,173 个不透明像素，以及 1,131–1,163 个透明背景像素。
各图标的可见左边界在 x=3–5，右边界在 x=42–44，上边界在 y=2–5。
下边界在 y=42–47。图案可以触及裁切区域底边。
图形的圆形轮廓来自源贴图。图鉴和战斗行动界面还共用 `IconClip` 控件。请在这些按钮上预览最终形状。

立绘图集为 `res://content/summons/large_summon_icons.png`，尺寸为 600×256 像素。
符号图集为 `res://assets/icons/summon_icons.png`，尺寸为 96×32 像素。
行动图集为 `res://assets/icons/skill_button_icons.png`，尺寸为 576×760 像素。它也包含其他类型的行动图标。

| 星灵 | 立绘裁切区域 x,y,w,h | 可见像素边界 x0,y0,x1,y1 | 立绘形状 | 符号 x,y | 演出 RGB |
| --- | --- | --- | --- | --- | --- |
| 专注 | `500,0,100,128` | `0,0,98,126` | 盘绕的绿色长蛇 | `80,0` | `126,210,177` |
| 优雅 | `0,0,102,128` | `0,1,99,127` | 黄色带翼身影 | `0,0` | `216,209,6` |
| 贪婪 | `102,0,88,111` | `0,16,87,110` | 拖着球体的红色眼睛 | `16,0` | `154,25,25` |
| 荣耀 | `203,0,97,128` | `0,12,93,122` | 蓝色带翼身影 | `32,0` | `31,107,233` |
| 发明 | `1,128,98,128` | `0,0,97,127` | 橙色披甲马 | `0,16` | `241,105,34` |
| 记忆 | `200,128,100,128` | `4,1,95,123` | 漂浮的绿色面具 | `32,16` | `29,195,129` |
| 威能 | `302,12,97,116` | `3,8,96,107` | 树根外露的金色大树 | `48,0` | `180,174,2` |
| 孤寂 | `400,0,100,100` | `0,1,99,99` | 身披深色斗篷的身影 | `64,0` | `61,61,82` |
| 怨恨 | `300,128,100,128` | `1,0,99,127` | 向下俯冲的灰白色飞鸟 | `48,16` | `255,255,255` |
| 远见 | `500,128,100,128` | `6,0,94,127` | 手持法杖的蓝色兜帽身影 | `80,16` | `31,107,233` |
| 才智 | `402,129,97,127` | `0,0,96,126` | 阅读书本的橙色身影 | `64,16` | `250,144,98` |
| 震怒 | `100,128,100,128` | `0,0,99,127` | 由红色火焰构成的身影 | `16,16` | `219,36,36` |

立绘在 `res://ui/codex/SummonCodexPage.gd:77–85` 和 `res://src/context/CinematicsController.gd:126–162` 中设置。
奖励界面在 `res://ui/camp/SummonRewardScreen.gd:74–89` 读取行动图标和星灵立绘。
战斗界面和图鉴按钮直接读取 `icon_48x48`。参见 `res://ui/action_panel/detail_hud/UnitDetailHud.gd:144–154` 和 `res://ui/codex/SkillButton.gd:9–18`。
裁切和按钮美术参见 `res://ui/codex/codex_skill_button.tscn` 和 `res://ui/action_panel/detail_hud/skill_panel_button.tscn`。
原版小符号在 `res://ui/codex/SummonCodex.gd:85–98` 和 `res://src/context/CinematicsController.gd:169–175` 中设置。

### 施放与奖励共用的美术

立绘是静态剪影。施放逻辑按贴图的原始尺寸叠加立绘，并对缩放和不透明度应用动画。
施放与奖励共用同一个循环动画场景。两者都用 `cinematic_color` 为循环动画和粒子着色。
施放时也会对地图着色。循环动画包含 4 帧 80×100 像素的后景画面，以及 1 帧空的前景画面。
后景帧在勇士身后形成光效，场景偏移量为 `0,-30`。
参见 `res://src/unit/Skill_Player.gd:132–160,190–191` 和 `res://ui/camp/SummonRewardScreen.gd:290–320`。

| `res://` 下的资源 | 尺寸与透明度 | 用途 |
| --- | --- | --- |
| `content/summons/summon_loop_large_greyscale_sheet.png` | 320×100 像素。含 4 帧 80×100 像素画面，alpha 值只有 0 或 255。 | `summon_vfx_sprite.tscn` 用这些帧作为后景循环动画。前景循环动画只有 1 帧，且该帧为空。 |
| `assets/particles/summon_particle_sprite_sheet.png` | 35×7 像素。含 5 个 7×7 像素区域，alpha 值只有 0 或 255。 | `assets/particles/summon_particle_texture.tscn` 用于显示闪光粒子。 |
| `ui/reward_banner_backround_sheet.png` | 222×180 像素，alpha 值只有 0 或 255。两个场景均使用裁切区域 `0,120,222,60`。 | 奖励界面和星灵行动解锁浮层的标题美术。 |
| `assets/maps/summon_reward_tile_sheet.png` | 640×360 像素，完全不透明。 | `assets/maps/summon_reward_map.tscn` 中使用整张贴图作为图块。 |
| `ui/action_panel/hud_slot_sheet.png` | 540×540 像素，alpha 值只有 0 或 255。图鉴和战斗界面使用 54×54 像素的裁切区域。 | 共用的按钮边框和图标裁切用图形。 |
| `assets/icons/lock_icons.png` | 240×96 像素，alpha 值只有 0 或 255。图鉴按钮使用 32×32 像素的裁切区域。 | 行动处于锁定或不可用状态时的覆盖图标。 |
| `assets/icons/role_icons.png` | 128×128 像素，alpha 值只有 0 或 255。星灵面板使用 16×16 像素的裁切区域。 | 图鉴和解锁浮层上的定位标记。 |
| `ui/action_panel/summon_card_central.png` | 460×94 像素，alpha 值只有 0 或 255。 | `ui/action_panel/detail_hud/unit_detail_hud.tscn` 中星灵行动卡的中央背景。 |
| `ui/header/summon_border.png` | 640×360 像素，alpha 值只有 0 或 255。可见像素位于 x=0–126。 | `root_scene.tscn` 和 `ui/HUD.gd:356–373` 中目标选择时的左侧边框。 |

资源包还包含以下贴图。此次核对的脚本和场景未能确认它们在当前星灵界面中的显示位置。

| 资源包内的贴图 | 实测尺寸 |
| --- | --- |
| `assets/maps/summon_reward_header_background.png` | 320×90 像素 |
| `content/summons/summon_loop_sheet.png` | 320×100 像素 |
| `scenes/world_map/summon_icon_background.png` | 24×24 像素 |
| `scenes/world_map/world_map_summon_card_background.png` | 340×121 像素 |
| `ui/action_panel/detail_hud/side_card_summon.png` | 461×96 像素 |
| `ui/action_panel/detail_hud/unit_hud_background_summon.png` | 160×80 像素 |
| `ui/action_panel/summon_skill_name_background.png` | 154×20 像素 |

这些贴图的 alpha 值只有 0 或 255。选择界面素材时，以上方已确认的资源引用为依据。

### 可选音效与星灵行动特效

星灵资源的 `entering_sfx` 和 `entered_sfx` 保存出场特效序列。施放时，游戏分别在出场开始和立绘出现后播放它们。
专注将自有的出场音效与共用的镜头震动结合。它的第二个序列只有镜头震动，没有音效。
每个行动都可以分别绑定 `primary_sfx` 和 `secondary_sfx`。此构建有 56 个行动绑定了主序列，10 个绑定了次序列。
行动脚本或事件也可另行触发特效。

音效、视觉特效和镜头字段参见 `res://assets/sfx/SpecialEffectSequence.gd:2–17`。
动画、触发帧和分层字段参见 `res://assets/sfx/VisualEffect.gd:1–31`。

| `res://assets/sfx/` 下的序列目录 | 实测图集画布尺寸 |
| --- | --- |
| `absorb/` | 绿色吸收特效为 1,400×100 像素。 |
| `cage/` | 前景为 960×112 像素，后景为 576×112 像素。 |
| `cult_deprecated/` | 爆发特效为 890×109 像素，献祭特效为 1,216×47 像素。 |
| `dagger/` | 红色匕首的后景为 792×64 像素，前景为 936×64 像素。 |
| `drain/` | 黑色汲取特效为 1,400×100 像素。 |
| `earth_impact/` | 前景和后景各为 2,400×120 像素。 |
| `explosion/` | 爆炸特效为 960×96 像素。 |
| `fireball/` | 灰色、红色和黄色火球各为 1,100×100 像素。 |
| `lightning/` | 闪电为 1,078×320 像素。 |
| `pulse/` | 白色脉冲为 1,600×100 像素。 |
| `ribbon_beam/` | 带状光束为 1,012×360 像素。 |
| `sky_laser/` | 天空激光为 2,646×360 像素。 |
| `vines/` | 前景和后景各为 1,824×80 像素。 |
| `wind/` | 白色风效的前景和后景各为 960×120 像素。 |

表中列出行动目录引用的特效类别。各序列资源指定了实际使用的动画。这些贴图的 alpha 值只有 0 或 255，且四角透明。
部分场景有不同配色。查看 `VisualEffect.animation_name` 和对应场景的 `SpriteFrames`，确定实际使用的裁切区域。
例如，`focus/heavens_spear/heavens_spear.tres` 将带状光束设为主特效，将天空激光设为次特效。

## 制作模组

1. 改造星灵外观时，修改其贴图字段和 `cinematic_color`。保持相关 ID 不变，使存档引用继续有效。
2. 为新行动指定稳定的 ID。绑定 `summon`、`role_restriction` 和 `logic_script`。将星灵行动图标绑定到 `GameSkill.icon_48x48`。配置对应的模板和特效。
3. 将星灵立绘绑定到 `GameSummon.icon_large`，小标识绑定到 `GameSummon.icon_16x16`。添加符合条件的星灵行动。如需让队长开局获得标志星灵行动，设置勇士职业资源的 `signature_summon_skill`。
4. 加入自制贴图。立绘采用约 100×128 像素的透明画布，符号为 16×16 像素，行动图标为 48×48 像素。
5. 为每段自定义动画设置裁切区域和触发帧。检查勇士前景和后景的显示。
6. 将模组自己的源文件放在 `your_mods/<mod_directory_name>/` 下。安装前调用 `validate_mod`。

新增行为通常继承 `Skill_Player`。时间循环这类行动使用 `Skill_CopyPrevious`。
行动可以配置伤害、生命、状态变化、资源变化、引用的卷轴和特效。
为新增行动建立引用时，使用同一个星灵资源实例和原版定位资源。
数据字段参见 `res://src/game_data/GameAbility.gd:2–72` 和 `res://content/summons/GameSummon.gd:2–13`。
行动实例的创建见 `res://src/context/UnitFactory.gd:102–111`。

原版扫描器会遍历 `res://content/summons/`，并分别缓存星灵和星灵行动。
模组资源位于原版扫描路径之外时，检查两个缓存数组是否都包含预期的资源。
`RootScene._ready()` 在游戏循环开始前重建行动缓存。应在恢复存档和初始化图鉴前完成注册。
存档记录已装备的行动 ID，并从行动注册表恢复对应资源。找不到对应 ID 时，游戏会弃用该行动。
参见 `res://RootScene.gd:43–47,111–128`、`res://src/GameData.gd:9–30,311–348` 和 `res://src/player_data/PlayerTeamMember.gd:44–45,70–79`。

当前图鉴有 12 个星灵标签页，每种定位有 3 个行动按钮。
添加第 13 个星灵或为同一星灵的某种定位添加第 4 个行动时，先扩展对应的图鉴控件。
分别测试奖励选择和图鉴访问。确认完全重启游戏后，存档能按 ID 恢复所选行动。
参见 `res://ui/codex/summon_codex.tscn`、`res://ui/codex/codex_role_skill_set.tscn` 和 `res://ui/codex/SummonCodex.gd:56–100`。

隔离运行的 macOS 游戏进程确认了 12 个星灵资源、全部 78 个星灵行动，以及每种定位各 26 个行动。

## 复现测量

从资源字段读取每个 `AtlasTexture.region`。按引用的 PNG 的 `.import` 条目找到导出的 `.ctex` 文件。
本次检查的贴图使用无损 WebP 编码。解码为 RGBA 后，分别统计 alpha 为 0、255 和介于两者之间的像素数。
表中尺寸均为游戏界面缩放前的源像素尺寸。核查范围包括原版素材和原版序列化设置。

## 相关资料

- [勇士、行动与升级项目](champions.zh-CN.md)
- [卷轴](scrolls.zh-CN.md)
- [美术规格示例](art-samples.zh-CN.md)
