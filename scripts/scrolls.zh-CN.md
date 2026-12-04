# 卷轴

对应[英文原文](../docs/scrolls.md)。本次统计使用完整版配置。Steam 应用 ID 为 `3991790`，构建号为 `27106769`。macOS 游戏包使用 Godot `4.7.0`，PCK 索引指纹为 `89f19763c51f619e`。实际像素样本见[原版美术样本](art-samples.zh-CN.md)。

## 一共有多少卷轴？

原版共注册 **84 个不同的卷轴 ID**。12 名勇士的卷轴池共有 81 个，公共池有 3 个。每个 ID 只属于其中一个池。

| 来源 | 升级项目改变池子前可参与抽取 | 默认排除 | 不同 ID 总数 |
| --- | ---: | ---: | ---: |
| 勇士专有卷轴池 | 60 | 21 | 81 |
| 公共卷轴池 | 3 | 0 | 3 |
| 合计 | **63** | **21** | **84** |

每名勇士提供 5 个默认卷轴。其余条目包括强化版、合并两种效果的卷轴，以及由升级项目直接给予的卷轴。拥有独立 ID 的版本各计一次。单支队伍能抽到的卷轴只是全图鉴的一部分。

| 卷轴等级 | 勇士默认 | 勇士条件获取 | 公共 | ID 总数 |
| --- | ---: | ---: | ---: | ---: |
| 1 | 24 | 17 | 2 | 43 |
| 3 | 24 | 4 | 1 | 29 |
| 5 | 12 | 0 | 0 | 12 |

这个构建中没有 2 级或 4 级原版卷轴。

`res://src/GameData.gd:291` 在 `res://content/spells` 和 `res://content/champions` 下选取 `GameSpell` 资源。第 303 行的 `get_common_spells()` 单独扫描 `res://content/spells/common`。每名勇士的归属清单来自 `res://content/champions/<champion>/<champion>_job.tres` 的 `spell_pool` 字段。

在隔离游戏进程中读取注册表与勇士卷轴池，得到总数 84、勇士专有 81、公共 3。再次统计得到 60 个勇士默认条目、63 个不同的图标裁区。第二个进程使用游戏自己的序列化和读取逻辑，对 84 个 ID 逐项写入并读回。三个公共卷轴分别放入并移出物品栏后，每局限取一次的标记仍有效。装备「急救包」时，持有卷轴和奖励池均发生替换；移除「急救包」后再次检查了奖励池。

## 奖励、归属与开局卷轴

- 常规奖励池合并当前队员的卷轴池。游戏先检查解锁状态和默认排除标记。
- 教程以外，队伍人数达到游戏中勇士定位的数量（3）时，公共卷轴才加入候选。
- 装备的升级项目可以增删候选卷轴。随后游戏按卷轴等级、显式排除清单和本局隐藏清单过滤。
- 游戏优先选物品栏里还没有的卷轴，再优先选近期没有轮到的卷轴，最后按权重抽取。
- 如果模组提供的队员卷轴池为空，游戏会从全局注册表取候选。原版 12 名勇士的卷轴池都有内容。
- 勇士归属决定其所在的池。其他效果也能让队伍拿到队外勇士的卷轴，例如建筑师的「外交」能从队外抽取 3 级卷轴。
- 在常规选队流程中，档案中的「地区解放数量」大于零时，每名入选勇士提供自己卷轴池的第一项。池为空时才回退到标志卷轴。
- 角斗士经此流程提供「全军突进」，其标志卷轴字段却指向「地震」。屠户提供「吞噬」，其标志卷轴字段指向角斗士的「全军突进」。

奖励与选队见 `res://src/player_data/Player.gd:153`、`res://src/player_data/PlayerInventory.gd:63` 和 `res://src/game_state/GameState_SelectingTeamMembers.gd:95`。队外获取见 `res://src/Ability.gd:243` 和 `res://content/champions/architect/upgrades/diplomacy/ChampionPassive_Diplomacy.gd:11`。

## 公共卷轴

三个公共卷轴都设置了 `limited_to_once_per_run`。卷轴一旦进入物品栏，该 ID 就从本局后续常规奖励中隐藏，用掉后也不会重新出现。营地还会在玩家等级达到 `hidden_at_level` 时隐藏对应卷轴。表中的卷轴等级对应 `power_level`。资源路径相对于 `res://content/spells/common/`。

| 卷轴 | 卷轴等级 | 开始隐藏的玩家等级 | 效果 | 资源路径 |
| --- | ---: | ---: | --- | --- |
| 英雄试炼 | 1 | 3 | 随机选中一名没有「保护」的天外之族，给予「保护」。获得 25 经验。 | `challenge/challenge_1.tres` |
| 黑暗交易 | 3 | 5 | 给予所有没有「保护」的天外之族「保护」。每个受影响的目标提供 40 经验。 | `challenge/challenge_2.tres` |
| 献祭 | 1 | 3 | 对所有勇士造成 2 点伤害。每个目标提供 15 经验。 | `sacrifice/sacrifice_1.tres` |

三个资源分别引用同目录的 `Spell_Challenge.gd`、`Spell_Challenge2.gd` 和 `Spell_Sacrifice.gd`。获取时隐藏和营地等级隐藏分别见 `res://src/player_data/PlayerInventory.gd:149` 和 `res://src/battle_state/BattleState_ViewingVictory.gd:262`。

## 卷轴美术规格

每个卷轴的 `icon_48x48` 绑定一个 **48 × 48 像素的正方形裁区**。全部 84 个卷轴的 `icon_16x16`、`icon_12x12` 都为空。绘制内容是不规则像素剪影，周围透明，边框、等级徽记和背景由共用界面单独绘制。

| 原始纹理 | 图集尺寸（像素） | 引用卷轴数 | 不同裁区数 |
| --- | ---: | ---: | ---: |
| `res://assets/icons/scroll_icons.png` | 768 × 384 | 83 | 62 |
| `res://assets/icons/spell_icons.png` | 768 × 384 | 1 | 1 |

「烟幕」使用第二张图集的 `(432,144,48,48)`。强化卷轴可以沿用基础版插图。角斗士的「全军突进」和先知的「白风」共用 `(576,144)` 开始的裁区。三个公共卷轴各用一个不同的裁区。

实测时解码两张导入纹理，再逐一读取绑定裁区。每个裁区的 Alpha 只有 0 或 255，四角全部透明。实际绘制内容的外接矩形宽 24–43 像素、高 24–39 像素。交付画布保持 48 × 48 像素，画布内的剪影大小可变。

`res://ui/button/spell/SpellButton.gd:14` 绑定卷轴图标，从世界等级资源读取等级徽记（`GameLevel.icon_12x12`），再单独选择等级背景。原版 1、3、5 级徽记的实际裁区分别为 8 × 10、12 × 10、12 × 10 像素。例如「地震」的资源 `res://content/champions/gladiator/spells/earthquake/earthquake.tres` 使用裁区 `(576,192,48,48)`。

## 制作卷轴模组

| 工作项 | 原版的数据与行为 |
| --- | --- |
| 数据与身份 | `GameSpell` 保存显示名称、描述、图标、逻辑脚本和卷轴等级。新增卷轴使用独立且稳定的 ID。 |
| 效果 | `GameAbility` 提供伤害、生命、状态变化、资源变化模板，以及关联能力、提示信息引用和两组效果序列。填写实现会读取的字段。 |
| 选取目标与施放 | 逻辑类继承 `Spell`。填写预览所需的受影响单位或地块，实现施放结果，并让自定义动画的命中时点与效果同步。 |
| 常规勇士奖励 | 把资源加入目标勇士的卷轴池。池中顺序决定开局卷轴。存档恢复物品栏时需要能在全局注册表中找到该资源。 |
| 常规公共奖励 | 同时加入全局注册表和公共注册表。在教程以外用满编队伍检查奖励。 |
| 通过升级项目解锁 | 设置默认排除标记，并在升级项目中指定获取方式。替换或合并卷轴时，填写从池中移除与加入的数组。 |
| 直接给予 | 猎手的「狙击」会移除「瞄准」，并在战斗开始或天外之族死亡时，通过事件响应直接给予「狩猎」。 |
| 重启后保持身份 | 根场景会在启动时重建卷轴缓存。运行时新增的资源应在缓存重建后、游戏解析存档 ID 前注册。 |
| 美术与文字 | 提供 48 像素图标和本地化名称，保留描述引用的占位符。检查预览、卡面、屏幕上的效果和施放后的物品栏。 |

`res://content/spells/GameSpell.gd:4` 定义默认等级和可获取性标记，其父类位于 `res://src/game_data/GameAbility.gd`。
`res://src/game_data/GameDataResource.gd:12` 解析运行时 ID，强制指定 ID 时的名称行为见 `tr_name()`。
`res://content/spells/Spell.gd:40` 准备目标并判断能否施放。`res://src/command/Command_CastSpell.gd:32` 先从物品栏移除卷轴，再执行效果。
`res://src/player_data/PlayerSpell.gd:14` 按 ID 保存与恢复卷轴。`res://RootScene.gd:46` 调用缓存重建。
「狩猎」的直接获取见 `res://content/champions/hunter/upgrades/sniper/ChampionPassive_Sniper.gd:6`。

## 完整目录

各勇士的条目按原版卷轴池顺序排列。满足上文所述的选队条件时，每组第一项为开局卷轴。「默认」表示符合默认纳入条件，其余勇士条目列出具体给予或加入该卷轴的升级项目。图标坐标为 48 像素裁区的左上角；「烟幕」使用上文的第二张图集。中文显示名取自游戏资源与 `res://localization/zh.po`。英文名列供对照原文。

### 侍祭

| 卷轴 | 英文原名 | 资源 ID | 卷轴等级 | 获取方式或升级项目 | 图标 x, y |
| --- | --- | --- | ---: | --- | --- |
| 赎罪 | Penance | `SPELL_PENANCE` | 1 | 默认 | 432, 192 |
| 招魂 | Evoke | `SPELL_EVOKE` | 1 | 默认 | 432, 144 |
| 心灵鞭笞 | Psychic Whip | `SPELL_PSYCHIC_WHIP` | 3 | 默认 | 432, 240 |
| 圣餐 | Communion | `SPELL_COMMUNION` | 3 | 默认 | 432, 288 |
| 清算 | Reckoning | `SPELL_RECKONING` | 5 | 默认 | 432, 336 |
| 招魂+ | Evoke+ | `SPELL_EVOKE_2` | 1 | 吟诵 | 432, 144 |

### 建筑师

| 卷轴 | 英文原名 | 资源 ID | 卷轴等级 | 获取方式或升级项目 | 图标 x, y |
| --- | --- | --- | ---: | --- | --- |
| 聚合 | Aggregate | `SPELL_AGGREGATE` | 1 | 默认 | 672, 336 |
| 二稿 | Second Draft | `SPELL_SECOND_DRAFT` | 1 | 默认 | 672, 288 |
| 平方 | Square | `SPELL_SQUARE` | 3 | 默认 | 672, 192 |
| 立方 | Cube | `SPELL_CUBE` | 3 | 默认 | 672, 144 |
| 灵光一闪 | Eureka | `SPELL_EUREKA` | 5 | 默认 | 672, 240 |
| 聚合+ | Aggregate+ | `SPELL_AGGREGATE_2` | 1 | 过目不忘 | 672, 336 |
| 平方+ | Square+ | `SPELL_SQUARE_2` | 3 | 双焦眼镜 | 672, 192 |
| 立方+ | Cube+ | `SPELL_CUBE_2` | 3 | 双焦眼镜 | 672, 144 |
| 定稿 | Final Draft | `SPELL_FINAL_DRAFT` | 1 | 急救包 | 672, 288 |

### 铁壁

| 卷轴 | 英文原名 | 资源 ID | 卷轴等级 | 获取方式或升级项目 | 图标 x, y |
| --- | --- | --- | ---: | --- | --- |
| 守护 | Guard | `SPELL_GUARD` | 1 | 默认 | 96, 192 |
| 镇定 | Calm | `SPELL_CALM` | 1 | 默认 | 96, 144 |
| 鼓舞 | Inspire | `SPELL_INSPIRE` | 3 | 默认 | 96, 288 |
| 奋勇再战 | Heroize | `SPELL_HEROIZE` | 3 | 默认 | 96, 240 |
| 神盾 | Aegis | `SPELL_AEGIS` | 5 | 默认 | 96, 336 |
| 守护+ | Guard+ | `SPELL_GUARD_2` | 1 | 庇护 | 96, 192 |

### 炮手

| 卷轴 | 英文原名 | 资源 ID | 卷轴等级 | 获取方式或升级项目 | 图标 x, y |
| --- | --- | --- | ---: | --- | --- |
| 引爆 | Detonate | `SPELL_DETONATE` | 1 | 默认 | 192, 192 |
| 烟幕 | Smokescreen | `SPELL_SMOKESCREEN` | 1 | 默认 | 432, 144 |
| 爆破 | Demolish | `SPELL_DEMOLISH` | 3 | 默认 | 192, 288 |
| 齐射 | Salvo | `SPELL_SALVO` | 3 | 默认 | 192, 240 |
| 喷发 | Eruption | `SPELL_ERUPTION` | 5 | 默认 | 192, 336 |
| 引爆+ | Detonate+ | `SPELL_DETONATE_2` | 1 | 烈性炸药 | 192, 192 |

### 屠户

| 卷轴 | 英文原名 | 资源 ID | 卷轴等级 | 获取方式或升级项目 | 图标 x, y |
| --- | --- | --- | ---: | --- | --- |
| 吞噬 | Consume | `SPELL_CONSUME` | 1 | 默认 | 528, 192 |
| 暗影波 | Shadow Wave | `SPELL_SHADOW_WAVE` | 1 | 默认 | 528, 144 |
| 震慑 | Terrify | `SPELL_TERRIFY` | 3 | 默认 | 528, 240 |
| 疯狂 | Insanity | `SPELL_INSANITY` | 3 | 默认 | 528, 288 |
| 灵魂劈斩 | Soul Cleave | `SPELL_SOUL_CLEAVE` | 5 | 默认 | 528, 336 |
| 吞噬+ | Consume+ | `SPELL_CONSUME_2` | 1 | 食腐者 | 528, 192 |

### 德鲁伊

| 卷轴 | 英文原名 | 资源 ID | 卷轴等级 | 获取方式或升级项目 | 图标 x, y |
| --- | --- | --- | ---: | --- | --- |
| 净化 | Purify | `SPELL_PURIFY` | 1 | 默认 | 336, 144 |
| 自然恢复 | Regenerate | `SPELL_REGENERATE` | 1 | 默认 | 336, 192 |
| 平分秋色 | Equinox | `SPELL_EQUINOX` | 3 | 默认 | 336, 240 |
| 增殖 | Proliferate | `SPELL_PROLIFERATE` | 3 | 默认 | 336, 288 |
| 万灵药 | Panacea | `SPELL_PANACEA` | 5 | 默认 | 336, 336 |
| 自然恢复+ | Regenerate+ | `SPELL_REGENERATE_2` | 1 | 自然的驳斥 | 336, 192 |

### 角斗士

| 卷轴 | 英文原名 | 资源 ID | 卷轴等级 | 获取方式或升级项目 | 图标 x, y |
| --- | --- | --- | ---: | --- | --- |
| 全军突进 | Rush | `SPELL_RUSH` | 1 | 默认 | 576, 144 |
| 地震 | Earthquake | `SPELL_EARTHQUAKE` | 1 | 默认 | 576, 192 |
| 喝彩 | Applause | `SPELL_APPLAUSE` | 3 | 默认 | 576, 240 |
| 裂隙 | Fissure | `SPELL_FISSURE` | 3 | 默认 | 576, 288 |
| 旋风 | Whirlwind | `SPELL_WHIRLWIND` | 5 | 默认 | 576, 336 |
| 地刺 | Earth Spike | `SPELL_EARTH_SPIKE` | 1 | 组合拳 | 576, 192 |

### 猎手

| 卷轴 | 英文原名 | 资源 ID | 卷轴等级 | 获取方式或升级项目 | 图标 x, y |
| --- | --- | --- | ---: | --- | --- |
| 瞄准 | Aim | `SPELL_AIM` | 1 | 默认 | 624, 144 |
| 潜行 | Sneak | `SPELL_SNEAK` | 1 | 默认 | 624, 192 |
| 藏身处 | Shelter | `SPELL_SHELTER` | 3 | 默认 | 624, 288 |
| 陷阱 | Trap | `SPELL_TRAP` | 3 | 默认 | 624, 240 |
| 锁定猎物 | Deadeye | `SPELL_DEADEYE` | 5 | 默认 | 624, 336 |
| 狩猎 | Hunt | `SPELL_HUNT` | 1 | 狙击 | 624, 144 |

### 先知

| 卷轴 | 英文原名 | 资源 ID | 卷轴等级 | 获取方式或升级项目 | 图标 x, y |
| --- | --- | --- | ---: | --- | --- |
| 寒意 | Chill | `SPELL_CHILL` | 1 | 默认 | 384, 144 |
| 推算命数 | Count Fates | `SPELL_COUNT_FATES` | 1 | 默认 | 384, 192 |
| 预见 | Foresight | `SPELL_FORESIGHT` | 3 | 默认 | 384, 288 |
| 回溯 | Reflection | `SPELL_REFLECTION` | 3 | 默认 | 384, 240 |
| 结晶 | Crystallize | `SPELL_CRYSTALLIZE` | 5 | 默认 | 384, 336 |
| 冻结 | Freeze | `SPELL_FREEZE` | 1 | 寒潮 | 384, 144 |
| 白风 | White Wind | `SPELL_WHITE_WIND` | 1 | 烈风 | 576, 144 |

### 术士

| 卷轴 | 英文原名 | 资源 ID | 卷轴等级 | 获取方式或升级项目 | 图标 x, y |
| --- | --- | --- | ---: | --- | --- |
| 落雷 | Lightning Bolt | `SPELL_LIGHTNING_BOLT` | 1 | 默认 | 288, 144 |
| 双重震击 | Double Shock | `SPELL_DOUBLE_SHOCK` | 1 | 默认 | 288, 288 |
| 闪电轰击 | Lightning Blast | `SPELL_LIGHTNING_BLAST` | 3 | 默认 | 288, 192 |
| 连环齐射 | Barrage | `SPELL_BARRAGE` | 3 | 默认 | 288, 240 |
| 焚毁 | Incinerate | `SPELL_INCINERATE` | 5 | 默认 | 288, 336 |
| 落雷+ | Lightning Bolt+ | `SPELL_LIGHTNING_BOLT_2` | 1 | 风暴召唤 | 288, 144 |
| 闪电轰击+ | Lightning Blast+ | `SPELL_LIGHTNING_BLAST_2` | 3 | 风暴召唤 | 288, 192 |
| 混沌之箭 | Chaos Bolt | `SPELL_CHAOS_BOLT` | 1 | 分裂 | 288, 288 |

### 圣殿骑士

| 卷轴 | 英文原名 | 资源 ID | 卷轴等级 | 获取方式或升级项目 | 图标 x, y |
| --- | --- | --- | ---: | --- | --- |
| 威吓 | Intimidate | `SPELL_INTIMIDATE` | 1 | 默认 | 144, 192 |
| 突刺 | Lunge | `SPELL_LUNGE` | 1 | 默认 | 144, 144 |
| 点燃斗志 | Enflame | `SPELL_ENFLAME` | 3 | 默认 | 144, 240 |
| 惩击 | Smite | `SPELL_SMITE` | 3 | 默认 | 144, 288 |
| 炼狱 | Inferno | `SPELL_INFERNO` | 5 | 默认 | 144, 336 |
| 威吓+ | Intimidate+ | `SPELL_INTIMIDATE_2` | 1 | 破像者 | 144, 192 |
| 心火 | Inner Fire | `SPELL_INNER_FIRE` | 1 | 红玉陈酿 | 144, 192 |

### 暴君

| 卷轴 | 英文原名 | 资源 ID | 卷轴等级 | 获取方式或升级项目 | 图标 x, y |
| --- | --- | --- | ---: | --- | --- |
| 斥力 | Repulse | `SPELL_REPULSE` | 1 | 默认 | 48, 144 |
| 镇压 | Quell | `SPELL_QUELL` | 1 | 默认 | 48, 192 |
| 战斗号召 | Call to Arms | `SPELL_CALL_TO_ARMS` | 3 | 默认 | 48, 288 |
| 瘴气 | Miasma | `SPELL_MIASMA` | 3 | 默认 | 48, 240 |
| 天蚀 | Eclipse | `SPELL_ECLIPSE` | 5 | 默认 | 48, 336 |
| 斥力+ | Repulse+ | `SPELL_REPULSE_2` | 1 | 暗影威压 | 48, 144 |
| 扭曲 | Distortion | `SPELL_DISTORTION` | 3 | 黑魔法 | 48, 240 |
| 荡平 | Raze | `SPELL_RAZE` | 1 | 盐碱地 | 48, 192 |

### 公共卷轴

| 卷轴 | 英文原名 | 资源 ID | 卷轴等级 | 获取方式或升级项目 | 图标 x, y |
| --- | --- | --- | ---: | --- | --- |
| 英雄试炼 | Heroes' Test | `SPELL_CHALLENGE_1` | 1 | 公共 | 672, 0 |
| 黑暗交易 | Dark Bargain | `SPELL_CHALLENGE_2` | 3 | 公共 | 672, 48 |
| 献祭 | Sacrifice | `SPELL_SACRIFICE_1` | 1 | 公共 | 720, 0 |

各勇士的配置见[勇士、行动、升级项目与美术](champions.zh-CN.md)。可装备的星灵行动见[星灵与星灵行动](zodiacs.zh-CN.md)。
