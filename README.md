# 弹斗场 · Rebound Duel

一款原创、可实际运行的 2D 小球自动战斗游戏：**吸血鬼「血之咬合」** 对阵 **魔术师「命运之牌」**，并扩充至 **17 名可玩角色**（另含枪骑士、铁卫、双刃舞者、爆破手、毒药师、冰术师、雷术师、回旋猎手、工程师、幻影刺客、重炮手、织网猎手、磁力师、蜂群使、反击武者）。双方在 640 × 640 的正方形封闭竞技场中自动运动、反弹、碰撞与释放技能，生命归零即分胜负。17 名角色按定位分为 **7 名近战**（默认贴身接触普攻 4 伤害 / 0.65 秒独立冷却 / 很短额外触及；HP 112–150，铁卫生命提升至 150 例外、基础移速 285–325）与 **10 名远程**（自动瞄准发射单个真实投射物，默认 2 伤害 / 1.1 秒独立冷却 / 射程 480 / 速度 500 / 碰撞半径 5；HP 88–100、基础移速 195–225；爆破手、雷术师、蜂群使、毒药师按本轮要求单独覆盖普攻参数），最低近战移速比最高远程高 26.7%；蜂群使的蜜蜂是 6 HP 的可受击召唤物，可被敌方普攻（含远程普攻投射物）、卡牌、炮弹、刀刃、回旋镖与范围技能击杀；织网猎手每次真实撞墙反弹都会在墙面留下锚点并牵出可伤害、减速的限时丝线。本轮（第九轮需求）重做了 **9 名角色**：蜂群使/毒药师精确半伤、枪骑士近斩远刺、铁卫 150 生命与旋盾 25% 减伤、双刃舞者主动弧斩与待机 30% 格挡、爆破手连发小爆弹与黏着炸弹、雷术师雷弹普攻与受伤闪电瞬移、工程师随机三塔（射击/医疗/陷阱）、反击武者 1 秒就绪受击瞬移反击（详见 5.3.1）。

运行环境：Node.js 22.8+（开发与验证使用 **Node.js 24.24.0**，Windows）。项目**零第三方依赖**：原生 ES Modules + Canvas 2D + Web Audio API + Node 内置测试与静态服务器。不需要 `npm install`，不加载任何外部字体、图片或音频，游戏逻辑完全可离线运行。

> 说明：任务建议优先采用 TypeScript + Vite；本环境要求零依赖、离线、不安装包，因此采用原生 ES Modules + Canvas 2D + 本地静态服务器/构建校验脚本的同等可靠方案。全部代码为原生 JavaScript（ES2022+），无需转译即可在现代浏览器运行。

## 1. 快速开始

在项目根目录执行（以下均为相对路径命令）：

| 目的 | 命令 | 说明 |
| --- | --- | --- |
| 启动开发服务器 | `npm run dev` | 默认监听 `http://127.0.0.1:5173/`；可加 `-- --port 5180` |
| 或直接启动 | `npm start` | 等同 `npm run dev` |
| 构建 | `npm run build` | 校验并复制到 `dist/`（纯静态 ES Modules，不压缩） |
| 预览构建产物 | `npm run preview` | 从 `dist/` 启动，默认 `http://127.0.0.1:4174/` |
| 自动化测试 | `npm test` | Node 内置测试运行器，105 项测试，当前约 2.9 秒 |
| 批量模拟与统计（历史口径） | `npm run simulate` | 240 场固定种子吸血鬼 vs 魔术师，写出 `reports/balance.json` 与 `reports/balance.md`（含与基线对比） |
| 基础定位交叉筛查 | `npm run simulate:roles` | 7 近战 × 10 远程全部配对，固定种子 1000/2000 并交换先后手，共 280 场，写出 `reports/basic-role-balance.json` |
| 真实浏览器验收（可选） | `npm run verify:browser` | 需要本机有 Chrome/Edge/Chromium；自动写出报告与截图；在受限沙箱中会失败，见第 8 节 |

手动打开：先运行 `npm run dev`，浏览器访问终端输出的本机地址。页面**默认自动开始**吸血鬼 vs 魔术师的对战。

## 2. 操作与观战

- **开始 / 暂停**：主按钮动态显示「暂停 / 继续对战」；结束后按钮禁用并改为「对局已结束」。
- **重新开始**：沿用当前种子、角色、场景，完全重置对局（抓取关系、状态计时器、卡牌、特效队列、HUD 抽牌行、提示计时器全部清理）。
- **随机新种子**：生成新的 32 位种子并立即重开。
- **手动种子**：输入 `0–4294967295` 的十进制整数，点击「应用并重开」或回车；非法输入会红框提示且不改变当前对局。
- **播放速度**：`0.5× / 1× / 2× / 4×`，只改变真实时间到模拟时间的累加倍率，不改变固定步结果。
- **静音切换**：右上角「声音 开 / 关」。音效全部由 Web Audio 程序合成（咬合、吸血、治疗、抽牌、卡牌命中、反弹、死亡、结束和弦）；浏览器要求首次用户手势后才能播放。
- **角色与场景选择**：下拉列表由 `characterRegistry` / `arenaRegistry` 自动生成；角色选项直接标注 `名称 · 近战/远程`，悬停标题/说明同时给出该角色普攻伤害、冷却与远程射程；允许同角色镜像对战、允许双方选择同一角色。更换后立即用当前种子重开。
- **纯观战**：右上角「纯观战」或快捷键 `S`，隐藏页眉、控制面板、页脚，只保留 HUD 与等比例放大的竞技场，适合录屏；`Esc`、再次按 `S` 或右上角「退出观战」退出。
- **结算**：胜负或超时后立即停止模拟，显示结果面板（胜者、原因、用时/超时规则、双方剩余生命），提供「再战（同种子）」「换种子再战」。平局显示「平局」。
- **键盘快捷键**：`空格` 暂停/继续，`R` 重开，`M` 静音，`S` 纯观战，`Esc` 退出纯观战。焦点在输入框/下拉框时不触发；焦点在按钮上时空格/回车交给按钮自身。

界面信息：

- 场地上方 HUD：双方名称、槽位 P1/P2、生命条与数值、核心技能名称、冷却/咬合/受控状态与进度条；独立「普攻」行显示 `近战普攻 4 · 0.65s` 或 `远程普攻 2 · 1.1s`（定位、伤害、独立冷却）及就绪/冷却/受控状态（技能 HUD 保持可用）；魔术师最近一次抽牌的数量与牌面点数（≥10 金色高亮）；中间为对局状态、当前时间 `mm:ss.t` 与种子。
- 球心：实时生命值数字（保留 1 位小数仅在非整数时）。
- 场内：冷却环（围绕球体）、控制虚线环、目标「被咬合 x.xs」药丸标签与剩余时间、吸血鬼与目标之间的血线及流动血珠、抽牌展开动画与牌面点数、卡牌紫色轨迹与自旋、命中白闪/火花/冲击环、伤害/治疗浮动数字；近战普攻采用简短普通打击火花，远程普攻使用通用安全绘制分支并按角色配色区分——毒药师绿色小毒弹、雷术师小电光弹、冰术师小冰弹、魔术师奥术魔法弹、重炮手小炮弹、工程师齿轮弹、回旋猎手回旋盘、磁力师磁极弹、蜂群使蜂巢弹、爆破手余烬弹；技能保留各自特效；蜜蜂等可受击召唤物带受击白闪、小生命条，死亡时播放消散冲击环与火花。
- 结束原因：击倒显示「XX 生命归零 · 用时 x 秒」；超时显示「达到 120.0 秒上限 · 剩余生命更高者获胜 / 双方剩余生命相同，判定平局」。

自适应：桌面端左侧场地 + 右侧控制面板；宽度 ≤ 980px 时单列；≤ 620px 时手机竖屏布局（HUD 时钟居上、两名角色并排，控制按钮 ≥44px 触控高度，字号与间距收紧）。画布保持逻辑比例，按设备像素比缩放。

## 3. 目录结构

```text
.
├─ index.html                  页面结构（含全部控件与结果面板）
├─ styles.css                  原创极简深色主题与响应式/纯观战样式
├─ package.json                npm 脚本；无 dependencies/devDependencies
├─ README.md
├─ src/
│  ├─ main.js                  浏览器入口：组装配置、注册表、界面并暴露只读调试句柄
│  ├─ config/
│  │  ├─ defaults.js           全部初始数值的单一来源
│  │  └─ config.js             deepMerge / 配置快照 / 角色与场景配置解析
│  ├─ core/
│  │  ├─ rng.js                Mulberry32 可复现 RNG、种子解析、随机新种子
│  │  ├─ events.js             统一事件日志 EventLog
│  │  ├─ registry.js           通用定义注册表
│  │  └─ simulation.js         固定步对战模拟、碰撞/移动调度、伤害/治疗/结束/清理
│  ├─ physics/
│  │  ├─ circles.js            圆形弹性碰撞、位置纠正、墙面反弹、速度边界、转向
│  │  ├─ bounds.js             矩形边界反弹辅助
│  │  └─ sweep.js              连续碰撞扫掠（点/圆移动 vs 圆、线段胶囊）；线段最近点
│  ├─ combat/
│  │  ├─ status.js             通用状态/控制/抓取管理器（减速、冲刺上限、无敌、减伤、受伤回调）
│  │  ├─ projectiles.js        通用投射物系统（扫掠、寿命、反弹、回调、护盾拦截）
│  │  ├─ fields.js             通用场地实体系统（寿命、归属清理、投射物拦截、事件、可受击召唤物生命/死亡）
│  │  └─ basic_attack.js       通用普攻：近战接触 / 远程自动瞄准真实投射物、独立冷却、统计与事件
│  ├─ characters/
│  │  ├─ registry.js           默认角色注册表（17 名角色，菜单自动生成）
│  │  ├─ shared.js             角色模块共用的小型辅助（状态刷新、击退、方向/边界）
│  │  ├─ vampire.js            吸血鬼定义：尖牙几何/命中/抓取/吸血/外观
│  │  ├─ magician.js           魔术师定义：抽牌/伤害/卡牌/牌面外观
│  │  └─ lancer.js / guardian.js / blade_dancer.js / demolitionist.js / poisoner.js /
│  │     frost_mage.js / stormcaller.js / boomeranger.js / engineer.js / phantom.js /
│  │     cannoneer.js / web_hunter.js / magnetist.js / swarmkeeper.js / counterpuncher.js
│  ├─ arenas/
│  │  ├─ registry.js           默认场景注册表（注册正方形）
│  │  └─ square.js             正方形场景：边界、出生点、背景/前景绘制
│  ├─ rendering/
│  │  ├─ renderer.js           Canvas 调度：球体/投射物/冷却环/控制标签/血线/数字
│  │  ├─ effects.js            事件驱动的粒子、血滴、冲击环、浮动数字
│  │  └─ audio.js              Web Audio 程序合成音效
│  ├─ game/
│  │  └─ session.js            BattleSession：开始/暂停/重开/倍速/事件游标/视觉时钟
│  └─ ui/
│     ├─ app.js                界面控制器（DOM、HUD、菜单、结果、快捷键）
│     ├─ menu.js               注册表 → 下拉菜单选项
│     ├─ hud.js                HUD 技能状态推导（与 DOM 解耦）
│     └─ format.js             时间/生命/数值格式化
├─ scripts/
│  ├─ serve.mjs                零依赖静态服务器（仅 127.0.0.1，GET/HEAD，防目录穿越）
│  ├─ build.mjs                构建：复制并校验 index.html / styles.css / src
│  ├─ simulate.mjs             吸血鬼 vs 魔术师批量无界面模拟、统计、对比、Markdown/JSON 报告（历史口径）
│  ├─ role-balance.mjs         7 近战 × 10 远程交叉筛查（固定种子、交换先后手，输出 reports/basic-role-balance.json）
│  ├─ browser-verify.mjs       无头浏览器端到端验收（CDP，本环境受限未跑通）
│  └─ lib/cdp.mjs              无第三方依赖的 DevTools 协议小客户端
├─ tests/                      node:test 自动化测试（见第 8 节）
├─ dist/                       构建产物（由 npm run build 生成）
└─ reports/
   ├─ balance.json / .md       最终参数 240 场真实统计（含与基线对比）
   ├─ balance-baseline.json/.md 原始参数基线（同 240 个种子）
   ├─ balance-intermediate.*   中间调参配置统计（同 240 个种子）
   ├─ basic-role-balance.json  近战×远程基础定位交叉筛查（280 场，最终共享参数）
   ├─ basic-role-balance-initial.json 共享参数调整前的一次初始筛查（280 场，历史对照）
   ├─ role-balance-round9.json 本轮九角色技能重做后轻量调参复测（280 场，最终报告）
   ├─ browser-verification.json 浏览器验收尝试记录（当前环境失败）
   └─ screenshots/             真实浏览器可用时由 verify:browser 写入
```

## 4. 核心设计

### 4.1 固定时间步与模拟顺序

- 逻辑场地 `640 × 640`，固定步长 `fixedDt = 1/120 s`；渲染使用 `requestAnimationFrame`，与模拟解耦。
- `BattleSession.advance(realDt)` 把真实帧间隔钳制到 `maxFrameDelta = 0.05 s`，乘以播放倍速后累加到固定步累加器；每帧最多 `maxStepsPerAdvance = 48` 步，防止卡顿后补步螺旋。测试验证了不同分帧、1× 与 4× 倍速产生**逐事件相同**的结果。
- 每步顺序（`src/core/simulation.js`）：
  1. 递减所有角色的技能冷却与独立普攻冷却（被控制时冷却也继续走，不重置）；
  2. 更新状态：周期结算 `onTick`、到期 `onExpire`、移除 `onRemove` 并发出事件；
  3. 调用场景模拟钩子 `arena.update(ctx, dt)`；
  4. 调用各角色 `definition.update(ctx, self, dt)`（朝向、施法、尖牙判定等）；
  5. 移动未钉住的角色，并按场景 `constrainBall` 反弹；抓取双方被钉住；
  6. 圆形弹性碰撞 + 位置纠正（多次迭代，贴墙也分离；抓取中的双方跳过普通碰撞）；碰撞后仍可触发普攻；
  7. 普通运动速度回复（速度低于基础速度时按 `speedRecoveryRate = 2.5/s` 逐步回升，不削减冲刺/击退）与速度边界（0.35×–1.5× 基础速度；零速按朝向补足，避免永久停止；上限防无限增长）；
  8. 场地实体（蜂群、炮塔、陷阱、炸弹、回旋镖等）更新与寿命/召唤物死亡清理；
  8.5 通用普攻发起：自身可行动且独立冷却就绪时，近战在接触范围（半径之和 + `reach`）内发动一次接触普攻（每步每个攻击者至多一次）；远程朝射程内敌人自动瞄准发射一枚真实 `kind='basic'` 投射物（发射时只计攻击次数）；
  9. 投射物子步推进、连续扫掠命中敌对主球或可受击召唤物、场景反弹/次数、寿命，以及护盾拦截；远程普攻命中时才结算伤害与命中统计；
  10. 达到 `maxMatchTime`（默认 120 s）则超时结算：仅按主战角色剩余生命判定胜者，完全相同则平局。
- 阶段中若出现致死伤害，会先按「伤害 → 死亡 →（实际伤害对应的）治疗」结算，再在阶段末统一清理并发出 `battleEnd`；之后的阶段/事件不再执行。

### 4.2 通用物理与反穿透

- 球体等质量完全弹性碰撞（恢复系数 1，可配置）；位置纠正按逆质量分配；贴墙后再次约束。主战球之间的身体碰撞在保留原有弹性反弹的同时，按接触范围自动触发通用普攻。
- 投射物使用连续碰撞检测：沿速度方向取若干采样圆（魔术师卡牌为 `[-halfLen, 0, +halfLen]` 三个采样圆，近似 22×32 的矩形/胶囊形牌面）做「移动点 vs 目标圆」扫掠，取最早命中参数 `t`。因此即便单步位移远大于目标直径也不会穿透（测试中 50000 单位/秒仍单步命中）。投射物通过共享目标接口检查主战球与可受击召唤物：先命中沿途最近目标，同位置优先主战球；不会命中己方所有者或同阵营召唤物。
- 卡牌生成步不提前移动/老化：从下一步开始推进，所以「施法事件时间 + lifetime」精确等于到期时间。
- 卡牌碰墙时：首次反弹并计数；达到 `maxBounces` 后再次碰墙即销毁（`projectileExpire.reason = 'wall'`）；超过寿命销毁（`reason = 'lifetime'`）。命中敌人立即造成一次伤害并销毁，`projectileId` 保证不会二次结算。

### 4.3 通用战斗 API

角色只通过 `ctx` 操作对战状态，核心不引用任何具体角色/场景：

`ctx.opponent(self)` / `ctx.opponents(self)`、`ctx.hostileTargets(source, options?)`、`ctx.damageTargets()`、`ctx.isHostile(source, target)`、`ctx.getEntity(id)`、`ctx.isSkillBlocked(entity)`、`ctx.isMovementBlocked(entity)`、`ctx.isPinned(entity)`、`ctx.getStatuses(entity, type?)`、`ctx.applyStatus(target, spec)`、`ctx.applyControl(source, target, spec)`、`ctx.removeStatus(target, status, reason)`、`ctx.spawnProjectile(spec)`、`ctx.spawnField(spec)`、`ctx.fieldsOf(sourceId, kind?)`、`ctx.removeField(field, reason)`、`ctx.emit(type, payload)`、`ctx.dealDamage(source, target, amount, meta)`、`ctx.heal(source, target, amount, meta)`、`ctx.constrainEntity(entity)`、`ctx.rng`、`ctx.time`、`ctx.arenaWidth/arenaHeight`、`ctx.config`。

- `dealDamage` 返回实际伤害（`min(amount, hpBefore)`），生命夹紧到 `0..maxHp`；主战角色归零时标记死亡、发出 `death` 并进入胜负结算；可受击召唤物归零时立即失效、移出有效目标并发出 `summonDeath`/`fieldRemove`，**不会**结束比赛。`heal` 返回实际治疗量，不越过 `maxHp`。`source` 为空视为环境伤害；`isHostile` 禁止所有者/同阵营单位互相造成敌对伤害。
- 普攻：所有主战角色在 `createFighters` 中自动解析 `combat.basicAttack`（默认近战模板）+ 可选 `combat.rangedBasicAttack`（远程模板）+ `characters.<id>.basicAttack` 覆盖，得到 `entity.basicAttack`、独立 `entity.basicCooldown` 与 `entity.stats`（`basicAttacks/basicHits/basicDamage`）。`basicAttack.mode` 集中声明定位：未声明或 `'melee'` 为近战（默认，兼容旧角色/第三方角色），`'ranged'` 为远程。近战范围 = 双方半径之和 + `reach`（默认 8 的很短触及），每步对接触范围内敌对目标按「主战球优先 → 距离最近 → 列表顺序稳定」选一个统一走 `dealDamage`（`attackType='basic'`、`kind='basic'`）。远程每步朝射程内敌对目标按同一优先级自动瞄准（带目标速度提前量）发射单个 `kind='basic'` 真实投射物（默认速度 500、碰撞半径 5、寿命 1.05s、`maxBounces=0` 不反弹，命中即销毁不穿透；通用远程模板支持可选 `impactRadius` / `impactKnockback`，接触后产生一次小范围爆炸并发出 `basicExplosion`，主目标与范围内其他敌对对象含可受击召唤物各结算一次 basic 伤害，护盾拦截先于爆炸处理，爆破手小爆弹即复用该通用能力）；`ProjectileSystem` 复用既有敌我判定与护盾拦截，命中时发出 `hit/damage`（含 `projectileId`）并更新 `basicHits/basicDamage`，发射时仅 `basicAttacks += 1` 并发出 `basicShot`。远程普攻不会触发毒/冻结/落雷/爆炸/卡牌/蜂群等技能效果；受眩晕/冻结/抓取等强制控制时暂停发起新普攻，但已发射弹道照常飞行命中。防御减伤、无敌闪避等既有规则对两类普攻同样生效。角色模块无需实现任何普攻代码。
- 控制/抓取是带标志的通用状态：`preventsMovement`、`preventsSkills`、`control`、`pinsSource`、`tickInterval`、`ticksTotal`、`onTick/onExpire/onRemove`。被 `preventsSkills` 的状态覆盖时，角色不能开始新的主动技能；已发出的投射物不受影响。
- 通用能力状态（供新角色复用，核心统一结算）：`moveMultiplier`（移动减速）、`speedCapMultiplier`（冲刺速度上限）、`invulnerable`（虚化闪避，伤害归零并发出 `evade`）、`damageTakenMultiplier`（伤害乘数，多个状态相乘叠加，铁卫旋盾 0.75 即 25% 减伤）、`onDamageResolved`（结算后回调）。
- 通用受击钩子：`dealDamage` 在扣除生命并发出 `damage` 事件之后、死亡判定之前，对主战角色调用角色定义的可选 `onDamaged(ctx, entity, info)`，`info = { source, rawAmount, amount, hpBefore, hpAfter, lethal, attackType, meta }`。`lethal` 为真表示本次伤害已把生命打到 0（不可被事后取消）；钩子内可安全触发位移/反击等被动（雷术师闪电瞬移、反击武者瞬移反击均基于此，核心不按角色 ID 特判）。钩子中嵌套结算导致的死亡由统一的 `if (!target.alive) return actual` 保护，避免重复死亡事件或覆盖 `deathSource`。
- 通用技能 HUD 钩子：`getSkillHud(entity)` 会优先调用角色定义的可选 `entity.definition.getSkillHud(entity, { cooldown, cooldownMax })`，返回 `{ state, label, fill }`，用于展示护盾剩余/减伤、双刃待机格挡、反击就绪倒计时等真实运行时状态；受控与旧角色仍走原有统一逻辑。
- `FieldSystem` 管理有寿命和归属的场地实体（黏着/飞行炸弹、三塔、陷阱、牵丝丝线、蜂群、回旋镖、护盾、双刃护体场、磁力场等）；实体到期、来源死亡、对战结束或重开时统一清理，并可通过 `onInterceptProjectile` 拦截敌方投射物。`spawnField` 传入 `maxHp`（或 `damageable: true`）即可把任意场地实体接入通用「可受击召唤物」接口：自动拥有唯一 `id`、`sourceId/ownerId`、`team`、位置、`radius`、`maxHp/hp`、`alive` 与原有 `lifetime`，可被普攻、投射物、范围/环绕/回旋技能通过共享目标接口命中并伤害；召唤物只共享受击与生命，不获得主战球专属的状态、控制、击退或胜负资格。单角色数量/寿命上限由各自技能配置约束，核心另设 128 个活跃场地实体硬上限。工程师的三种塔不设置 `maxHp/damageable`，统一为不可被攻击的场地实体。
- 线段场地效果复用：`physics/sweep.js` 提供 `closestPointOnSegment` 与解析连续扫掠 `sweepPointSegment(p0, p1, radius, ax, ay, bx, by)`（对「目标半径 + 线段半宽」的胶囊区域做扫掠，高速穿越不遗漏）；角色用普通 `ctx.spawnField` 场地实体承载端点/寿命/归属，在 `onUpdate` 中更新线段并统一走 `ctx.dealDamage` / `refreshStatus` / `ctx.emit`，`drawField` 按同一组端点与线宽绘制。织网猎手的 `webThread` 是首个实例。
- 通用几何/落点辅助（`src/characters/shared.js`）：`sweptArcHitsTarget` 做与可见弧形刀光一致的扇环命中判定（枪骑士弧斩、双刃舞者弧斩共用）；`findTeleportLanding` 沿理想方向在 20 个偏角中搜索经场景 `constrainBall` 约束、位移足够且不与对手重叠的合法瞬移落点（雷术师、反击武者共用）；`resolveAttackOwner` 把召唤物伤害来源归因到其归属主战角色。
- 所有伤害/治疗均以**实际结算值**记录；吸血治疗按该次实际伤害乘以 `healMultiplier` 计算。
- 蜂群使的蜜蜂使用 `unitMaxHp = 6` 配置；每只蜜蜂独立记录生命与归属，死亡/寿命到期后立即停止移动与蜇刺并从 `fieldsOf(sourceId, 'swarmUnit')` 数量统计中移除；重新召唤仍遵守原技能冷却与 `maxSwarm` 上限。

### 4.4 统一事件

`src/core/events.js` 的 `EventLog` 按顺序记录带 `seq`、`time` 的事件，供特效、音效、测试与统计共用：

`battleStart`、`cast`（`phase` 含 `anchor/slash/windup/thrust/throw/deploy/shield/blink/counter` 等）、`basicShot`（远程普攻发射：`sourceId/characterId/targetId/projectileId/angle/color/visual/damage`，`attackType='basic'`、`kind='basic'`、`skillId=null`）、`basicExplosion`（爆破手小爆弹范围爆炸：`x/y/radius/color/attackType='basic'`）、`wallBounce`（真实墙壁反弹通知：`entityId/characterId/arenaId/x/y/nx/ny/side/speed/radius/time`）、`hit`（`kind: basic | fang | drain | card | lance | shieldBash | blade | bomb | poison | poisonTick | frost | lightning | boomerang | turret | phantom | cannon | web | magnetAttract | magnetRepel | swarm | counterStrike`；枪骑士 `lance` 额外带 `mode: 'slash' | 'thrust'`）、`damage`、`heal`、`statusApply`、`statusRemove`（`reason: expired | death | end | manual | skill | shieldEnd | triggered`）、`death`、`battleEnd`、`projectileBounce`、`projectileExpire`、`projectileBlock`、`fieldSpawn`、`fieldExpire`、`fieldRemove`（击杀召唤物时 `reason: killed`；丝线达到数量上限替换时 `reason: maxThreads`；陷阱触发消耗 `reason: triggered`）、`summonDeath`、`explosion`、`lightning`、`evade`、`freeze`、`recoil`、`turretFire`、`shieldBash`、`bombStick`、`lightningBlink`、`counterBlink`、`counterExpire`、`healPulse`、`trapPlace`、`trapTrigger`、`webTrigger`、`counterReady`、`lanceDash`、`phantomDash`、`boomerangTurn`。

所有 `hit` / `damage`（以及 `cast`）事件都带 `attackType: 'basic' | 'skill'`：普攻为 `basic`，角色技能与持续伤害/召唤物伤害为 `skill`。命中召唤物时事件额外带 `targetType: 'summon'` 与 `ownerId`（被击召唤物所属主球），击杀时 `summonDeath` 记录 `ownerId/killerId/attackType/kind`，便于统计与归因；蜜蜂蜇刺等召唤物伤害的 `sourceId` 始终归因给其所有者。

同一种子与配置会输出逐事件相同的结果与日志（`tests/session.test.mjs` 直接 `deepEqual` 整个事件数组）。

### 4.5 角色定义契约 `CharacterDefinition`

```js
{
  id, name, title?, description?, color, accent,       // 身份与配色
  hud?: { detailLabel, detailText },                    // HUD 抽牌/提示行（可选）
  defaults,                                             // 角色默认数值（与集中配置合并）
  getInitialCooldown?(characterConfig, globalConfig),   // 初始冷却（默认 0）
  getCooldownDuration?(characterConfig),                // HUD/冷却环显示的总时长
  createState?({ characterConfig, config, entity }),    // 每实体独立运行时状态
  update?(ctx, self, dt),                                // 固定步行为
  onWallContact?(ctx, self, contact),                    // 可选：真实墙壁反弹通知（接触点/法线/对象/时间/step）
  onDamaged?(ctx, self, info),                           // 可选：通用受击钩子（扣血后、死亡判定前；info.lethal 标记致命）
  getSkillHud?(entity, { cooldown, cooldownMax }),       // 可选：返回真实技能 HUD { state, label, fill }
  onBattleEnd?(ctx, self, reason),                       // 可选：角色死亡/对战结束/重开时清理比赛级状态
  draw?(ctx, entity, view),                             // Canvas 外观；ctx 已平移到球心
  drawProjectile?(ctx, projectile, view),               // 可选：自定义技能投射物外观；通用普攻投射物走渲染器安全基础分支，不调用此方法
  drawField?(ctx, field, view)                          // 可选：自定义场地实体外观；ctx 已平移到实体位置
}
```

- 每个实体拥有独立的 `state`、`statuses`、`cooldown`、`basicCooldown`、`basicAttack`、`stats`、`facing` 等，同一角色镜像对战时互不共享。新注册角色无需实现普攻逻辑即自动获得通用普攻；可在 `defaults.basicAttack` 或集中配置 `characters.<id>.basicAttack` 中覆盖。
- `onWallContact` 只由场景报告的真实反弹触发（核心 `notifyWallContact` 校验对象/坐标后发出 `wallBounce` 再转交），`contact` 含 `x/y/nx/ny/side/speed/radius/time/step/object/entityId`；`onBattleEnd` 在结算/放弃旧模拟时由核心统一调用，旧角色可不实现。
- 渲染器在角色 `draw` 之后再绘制通用球心生命值、冷却环与控制标签。

### 4.6 场景定义契约 `ArenaDefinition`

```js
{
  id, name, description, width, height, defaults,
  spawnPoints?, getSpawnPoints(count, rng, arenaConfig)?,
  obstacles?, hazards?, environment?,                  // 可选场景数据，由本场景的钩子解释
  constrainBall(ball, radius, context),                 // 返回是否发生碰壁/位移
  constrainProjectile(projectile, context),             // 返回是否反弹
  update?(ctx, dt),                                     // 可选模拟钩子
  drawBackdrop?(ctx, view), drawForeground?(ctx, view)  // 可选场景表现
}
```

- `context` 包含 `width/height/config/arenaConfig/restitution/time/sim`，以及可选的通用墙壁碰撞通知回调 `onWallContact(object, contact)`（`contact` 至少含 `x/y/nx/ny/side/speed/time`）。场景在发生**真实反弹**（速度法向分量被反射）时可调用它；`square` 使用 `bounceInRect` 返回的 `contacts` 自动回调，只做位置纠正而没有反向的接触不会通知。未实现回调的旧场景与旧 `constrainBall` 布尔返回契约保持兼容。
- 核心在移动、投射物推进、抓取贴边摆放时只调用这些通用方法；圆形/带障碍场景不需要改核心。吸血鬼抓取摆放通过 `ctx.constrainEntity` 迭代贴合场景边界（临时圆形场景测试覆盖）。
- 场景可自行声明 `obstacles`、`hazards`、`environment` 等数据，并在 `constrainBall` / `constrainProjectile` 中处理障碍碰撞、在 `update(ctx, dt)` 中结算危险区/环境效果；这些特殊规则留在场景模块内，核心无需知晓。
- 默认场景 `square` 使用通用边界辅助 `bounceInRect` 实现四面镜墙；`bounceCircleInRect` 返回的 `contacts` 给出墙面切线接触点、内法线与入射法向速度，核心 `notifyWallContact` 会发出 `wallBounce` 事件并转交角色定义的可选 `onWallContact` 钩子。

## 5. 角色规则与最终数值

全部初始值集中在 **`src/config/defaults.js`**。修改该文件后刷新页面即可；建议同时运行 `npm test` 与 `npm run simulate`。

### 5.1 吸血鬼 · 血之咬合

- 初始数值：生命 120、半径 24、速度 300、质量 1（近战定位；见 5.4 定位与生命/速度表）。
- 尖牙：两枚白色尖牙由 `getFangGeometry(radius, facing, skill)` 统一生成几何；**绘制与命中胶囊使用同一组 base/tip 坐标**。每步以 `fangTurnRate = 9 rad/s` 朝目标转向。
- 触发：尖牙有效区域（每枚牙一个胶囊，半径 `fangHitRadius = 4.5`）接触敌方圆，且冷却为 0、自身未被控制、未在咬合中。主战球之间的普通身体接触不再只是无伤反弹，而会按通用普攻规则结算（见 5.4）；咬合期间双方被钉住/控制，暂停普攻。
- 咬合开始：立刻放置双方到接触距离 `holdDistance = 46`（沿原连线方向），速度清零、双方钉住；目标获得唯一 `grab` 控制状态：`control/preventsMovement/preventsSkills`，持续 `controlTime = 0.8 s`，`pinsSource = true` 同时钉住吸血鬼。
- 吸血：`ticksTotal = floor(controlTime / drainInterval + 1e-9)`；默认 `0.8 / 0.2 = 4` 次，每次在施加后 `0.2 s` 结算，伤害为**目标最大生命**的 `drainRatio = 3%`（默认 100 最大生命 → 每跳 3，共 12）；结算值四舍五入到 1e-6，避免浮点累积误差。每次按实际伤害 × `healMultiplier = 1` 治疗吸血鬼，满血后不产生多余治疗事件、不越界。
- 结束：最后跳到时后释放，双方沿连线获得相反方向 `releaseSpeed = 240` 的分离速度，并立刻把技能冷却设为 `cooldown = 2.4 s`。冷却期间即使尖牙再次接触也不会重咬；冷却按固定步递减，归零后的下一步才可再次触发。
- 清理：正常到期 `statusRemove.reason = 'expired'`；目标死亡为 `'death'`；超时/对战结束为 `'end'`。`onRemove` 清空 `state.activeGrab`；战斗结束同时清空所有状态计时器与卡牌，之后不会再有吸血跳或治疗。
- 表现：深红径向渐变球体、带高光的白色尖牙、咬合时轻微脉动、目标处的控制环/「被咬合」倒计时药丸、从目标流向吸血鬼的贝塞尔血线与血珠、跳动血滴粒子、浮动 `-3` / `+3`、冷却环与 HUD 冷却条、合成咬合/吸血/治疗音效。
- 最终调参：`fangLength` 从初始 38 调整为 **24**（保持明显尖牙外观，同时降低咬合距离/频率）。`holdDistance 46`、`releaseSpeed 240`、`controlTime 0.8`、`drainRatio 0.03`、`drainInterval 0.2`、`healMultiplier 1`、`cooldown 2.4` 保持需求给定初始值。

### 5.2 魔术师 · 命运之牌

- 初始数值：生命 96、半径 24、速度 215、质量 1（远程定位；通用普攻为奥术魔法弹投射物，见 5.4）。
- 施法：`castInterval = 1.6 s`，`initialCooldown = 0.8 s`。每次从统一对局 `ctx.rng` 抽取数量 `count = int(1, 4)`，再抽 `count` 个 `rank = int(1, 13)`（每次施法共 `count+1` 次 RNG 消耗；抽牌顺序固定，保证可复现）。结果写入 `state.lastDraw = { cards, count, at }`，发出 `cast` 事件，并在角色附近渲染短暂展开的牌面。
- 伤害：`baseDamage = 4`，点数 `≥ highRankThreshold = 10` 额外 `highRankBonus = 2` → 1–9 为 4，10–13 为 6。公式由 `computeCardDamage(skill, rank)` 实现，三个参数均可配置。
- 发射：朝目标大致方向（瞄准施法瞬间目标位置），在 `fanAngleDeg = 24°` 扇形内均匀散射；单张牌角度为 0；速度 `cardSpeed = 440`；从角色前方 `radius + 5` 处生成。
- 卡牌实体：渲染牌面 22×32、中央大号阿拉伯数字点数、魔术花色角标、金色高亮；碰撞为沿速度方向的三个采样圆胶囊（`hitWidthScale = 0.9` → 碰撞半径 9.9，纵向约 32）；`maxBounces = 1`（第一次碰墙反弹，第二次碰墙销毁）；`cardLifetime = 2.5 s`；命中首个敌人后造成一次伤害并立即消失。牌面以速度方向 + `sin(fxTime × 7 + phase) × 0.2 rad` 小幅自摆，牌面清晰可读。
- 控制：当自身带 `preventsSkills` 状态时，`update` 不开始新施法；已发射卡牌继续在投射物系统中飞行/命中/反弹/过期。冷却由核心继续计时，解除控制后按**剩余冷却**恢复施法；若冷却在控制期间已归零，解除控制当步立即施法。
- 表现：紫色径向渐变球体、奥术环与三颗四角星标识、施法时的短暂脉冲、角色上方扇形展开动画（先显示牌背再翻面，逐张弹出，按 `revealDuration = 0.9 s` 淡出）、HUD 抽牌行显示最近一次数量与点数、紫色渐变轨迹与光点、命中火花/白闪/浮动伤害、冷却环与 HUD 冷却条、随机音高的合成抽牌/命中音效。
- 最终调参：`fanAngleDeg` 从 30 调整为 **24°**（更集中的扇形提升命中稳定性，改善魔术师对局表现）。`castInterval 1.6`、`count 1–4`、`rank 1–13`、`baseDamage 4`、`highRankThreshold 10`、`highRankBonus 2`、`cardSpeed 440`、`maxBounces 1`、`cardLifetime 2.5` 保持需求给定初始值。

### 5.3 扩充角色阵容（15 名原创角色）

所有数值集中在 `src/config/defaults.js` 的 `characters.<id>` 下，可逐项覆盖。角色均为独立模块，只通过通用 API 与共享 `FieldSystem` / 状态能力交互，未向主循环、场景或 UI 硬编码：

| ID | 名称 | 定位 | 核心技能与定位 |
| --- | --- | --- | --- |
| `lancer` | 枪骑士 | 近战 | 「近斩远刺」：按实际表面距离判定——近身（≤45）大弧度挥砍 9，中距（45–175）蓄力直线突刺 14 并小幅冲刺；射程外保持就绪，冷却 1.7s |
| `guardian` | 铁卫 | 近战 | 「旋盾壁垒」：生命 150；展开 1.9s 金属巨盾，拦截投射物并使全部真实伤害 ×0.75（25% 减伤，与既有减伤相乘叠加）；盾击 5 并击退，冷却 3.5s |
| `blade_dancer` | 双刃舞者 | 近战 | 「双刃弧斩」：敌人进入 55 表面距离才错时挥出两柄弧形刀刃（每柄 5，周期 1.3s）；未挥刀且攻击范围内无敌人时，对进入护体范围的敌对飞行物 30% 概率拦截（每个飞行物只判定一次） |
| `demolitionist` | 爆破手 | 远程 | 「黏着爆弹」：普攻每 0.52s 投出小爆弹（2.5 伤害 / 半径 28 小范围爆炸，basic 标记）；技能投出黏土炸弹（15 伤害 / 半径 78 / 冷却 2.4s），接触敌人后黏着并跟随目标，0.7s 后引爆 |
| `poisoner` | 毒药师 | 远程 | 「毒液弹」：命中 1.5 并附加可叠加持续毒伤（最多 5 层，每层每 0.5s 0.75），重复命中续时加层；普攻 1 点（蜂群使/毒药师精确半伤规则，冷却与其他机制未改） |
| `frost_mage` | 冰术师 | 远程 | 「冰晶冻结」：冰晶伤害并减速，3 次命中冻结 0.55s，冻结带 3s 冷却；普攻小冰弹（不减速/冻结） |
| `stormcaller` | 雷术师 | 远程 | 「雷闪瞬移」：真实雷弹普攻（5 伤害 / 0.75s / 速度 520 / 射程 480 / 可拦截）；冷却就绪时受到一次实际非致命敌对伤害即远离攻击者瞬移 175 并进入 2.2s 冷却，已有弹道照常运动 |
| `boomeranger` | 回旋猎手 | 远程 | 「回旋镖」：去程与回程各可命中一次，随后自动返手；普攻回旋盘（不返手） |
| `engineer` | 工程师 | 远程 | 「三塔部署」：每次施法用 seeded RNG 按权重部署射击塔 50%（自动炮塔 5 伤害 / 0.55s）、医疗塔 25%（范围 170 每 0.8s 治疗 4）、陷阱塔 25%（布置限时陷阱，触发定身 0.6s）；三塔共享最多 3 座、寿命 6.2s、冷却 3.0s、均不可被攻击 |
| `phantom` | 幻影刺客 | 近战 | 「虚影突袭」：短暂虚化闪避全部伤害，随后高速突进近战重击 |
| `cannoneer` | 重炮手 | 远程 | 「重炮轰击」：蓄力 0.85s 预警后发射高伤重弹，开炮有显著后坐力；普攻小炮弹（不爆炸/无后坐） |
| `web_hunter` | 织网猎手 | 近战（控场） | 「墙壁牵丝」：真实撞墙反弹在墙面接触点留下锚点并拉出丝线（最长 320、最多 6 根、6.5 秒）；敌人穿越受到 1 点技能伤害并减速 30%（1.2 秒） |
| `magnetist` | 磁力师 | 远程（中远程） | 「磁极脉冲」：吸引/排斥交替力场扭曲敌人移动方向并造成伤害；普攻磁极弹 |
| `swarmkeeper` | 蜂群使 | 远程 | 「蜂群出击」：召唤限时追踪蜂群（每只 6 HP 可受击），最多 4 只；半伤后蜇刺 1.5、普攻 1，寿命 5s、冷却 1.8s 与其他机制不变 |
| `counterpuncher` | 反击武者 | 近战 | 「瞬影反击」：冷却完成后进入仅 1 秒的「反击就绪」窗口；窗口内受到实际非致命敌对伤害时先承受伤害，再瞬移到攻击者运动/面向方向背后反击 12 并击退，冷却 3.0s；一次窗口只反击一次，普攻保留 1.1s 贴身快拳（击退 120、额外触及 16） |

加上初始两名角色：近战 7 名为 `vampire / lancer / guardian / blade_dancer / phantom / web_hunter / counterpuncher`，远程 10 名为 `magician / demolitionist / poisoner / frost_mage / stormcaller / boomeranger / engineer / cannoneer / magnetist / swarmkeeper`。除本轮重做的 9 名角色外，其余 8 名角色保持上一轮机制与数值不变。

### 5.3.1 九角色技能重做与最终数值（本轮）

所有参数位于 `src/config/defaults.js` 的 `characters.<id>`；以下为最终值、机制要点与表现：

- **蜂群使 `swarmkeeper`（精确半伤）**：`basicAttack.damage = 1`、`skill.stingDamage = 1.5`（分别为上一轮 2、3 乘 0.5）；`unitMaxHp = 6`、最多 4 只、寿命 5s、冷却 1.8s、蜇刺间隔 0.6s 等其余参数不变。蜇刺与普攻事件均标记 `attackType='skill'/'basic'`，小数伤害按实际值结算与显示（`formatAmount(1.5) = "1.5"`、`formatAmount(0.75) = "0.75"`、生命保留最多两位小数且不向上取整）。
- **毒药师 `poisoner`（精确半伤）**：`basicAttack.damage = 1`、`skill.impactDamage = 1.5`、`skill.poisonDamagePerStack = 0.75`（上一轮 2、3、1.5 各自 ×0.5）；叠毒上限 5 层、每 0.5s 结算、持续 3s、冷却 1.05s 等不变。后续平衡不得修改上述两名角色的半伤规则。
- **枪骑士 `lancer`**：`cooldown 1.7s`、`slashGap 45`、`thrustRange 175`、`slashReach 55`（从自身表面向外的弧刃有效距离）、`slashArcDeg 115`、`slashDuration 0.22s`、`slashDamage 9`、`slashKnockback 150`、`windupDuration 0.16s`（`windupMoveFactor 0.55`，`turnRate 8`）、`thrustSpeed 620`、`thrustDuration 0.2s`（`thrustSpeedCapMultiplier 3.2`）、`lanceLength 54`、`thrustHitRadius 9`、`thrustDamage 14`、`thrustKnockback 330`、`cancelCooldown 0.5`。表面间隙 `gap = 中心距 - 双方半径`：`gap ≤ 45` 立刻起手大弧度挥砍，命中用 `sweptArcHitsTarget` 与可见扇环/枪刃一致，同一目标每次挥砍最多一次伤害；`45 < gap ≤ 175` 短暂蓄力（朝目标有限转向）后面向锁定方向直线伸枪突刺并以 620 短冲刺，实际枪身线段（球心前 0.35R 至 R+54，半径 9）扫掠命中，每目标一次；`gap > 175` 不施放、不进冷却、继续追近。冲刺受场景边界与控制状态统一处理（被眩晕/抓取等中断进入 0.5s 取消冷却）；技能未命中不产生伤害。表现含瞄准虚线、蓄力环、大弧度刀光与枪刃、伸长枪身/枪尖、冲刺拖影。
- **铁卫 `guardian`**：`maxHp 150`（明确高于原 135）；`cooldown 3.5s`、`shieldDuration 1.9s`、`shieldRadius 56`、`shieldSpinSpeed 4.2`、`damageTakenMultiplier 0.75`（25% 减伤，与既有减伤状态相乘叠加）、`bashRadius 58`、`bashDamage 5`、`bashKnockback 150`、`bashInterval 0.8s`、`bashInitialDelay 0.15s`。旋盾场展开时同步施加 `guardianShield` 状态（`damageTakenMultiplier 0.75`），对近战、范围、持续与未被拦截的远程等一切经 `dealDamage` 的真实伤害生效；护盾与状态同生共死（任一方结束/移除立即清理另一方），减伤随盾失效立刻结束，不存在永久无敌。护盾半径为实际拦截与可见外缘（拦截环形护盾场，`onInterceptProjectile` 连续扫掠）；重做视觉含实体金属盾面（旋转金属盘、铆钉、十字加强筋）、外圈金属护盾板、层次光环、剩余时间环、启动/拦截/盾击闪光与程序音效。
- **双刃舞者 `blade_dancer`**：`cooldown 1.3s`、`triggerGap 55`、`slashReach 55`、`slashArcDeg 115`、`bladeCount 2`、`swingInterval 0.16s`、`swingDuration 0.22s`、`recoveryDuration 0.16s`、`damage 5`、`knockback 60`、`interceptChance 0.3`、`guardRadius 40`、`guardFieldLifetime 600`。仅在未挥刀且无敌对目标进入 55 表面距离内时主动起手：面向目标依次错时挥出两柄反向弧形刀刃，每刃以 `sweptArcHitsTarget` 扫描与可见刀光一致的扇环，同一刃同一轮对同一目标最多一次伤害，一轮结束后（约 0.54s 动画）回到待机，下一轮在 1.3s 周期后。待机时以常驻 `bladeGuard` 场地实体接入 `FieldSystem.interceptProjectile`：仅敌对投射物（`ctx.isHostile`）在真实进入 40+投射物半径的护体范围时，先标记 `projectile.data.guardRolledBy` 再用对局 seeded `ctx.rng` 抽样一次，`roll < 0.30` 则立即销毁投射物并发出 `projectileBlock`/格挡闪光；失败后同一飞行物不再重抽；攻击中或攻击范围内存在敌人时不进入防御判定；非敌对/己方投射物不参与、不消耗 RNG。表现含待机交叉双刃、护体虚线圈、两道不同方向（粉/青）弧形刀光、残影与格挡十字闪光。
- **爆破手 `demolitionist`**：普攻覆盖 `damage 2.5`、`cooldown 0.52s`、`range 460`、`speed 460`、`hitRadius 6`、`lifetime 1.05s`、`knockback 45`、`impactRadius 28`、`impactKnockback 60`；通用远程普攻在接触后触发小范围爆炸（`basicExplosion` 视觉事件），主目标与范围内其他敌对对象（含可受击召唤物）各结算一次 `attackType='basic'`、`kind='basic'` 伤害并计入 `basicHits/basicDamage`（一次爆炸同一对象只扣一次），护盾拦截先于命中，因此被拦截时不会爆炸也不会绕过护盾。技能 `fuseBomb`：`cooldown 2.4s`、`throwSpeed 360`、`projectileRadius 9`、`projectileLifetime 1.6s`、`maxActive 2`、`fuse 0.7s`、`blastRadius 78`、`blastDamage 15`、`blastKnockback 280`。黏土炸弹为真实 `stickyBomb` 投射物（可被护盾拦截、撞墙/超时消散），命中敌对目标后转为 `stickyBomb` 场地实体（寿命 = 引信），每步按 `targetId` 在仍有效的 `damageTargets()` 中查找附着对象并同步位置；附着对象提前消失则停止追踪并停在最后位置等待引爆，不访问失效实体。爆炸只遍历 `hostileTargets(owner)` 并记录已伤害 ID，对自身/同阵营无伤害、同一对象仅一次。表现含飞行黏土弹、黏着胶泥、引信火花、倒计时环、爆炸范围预警与 `explosion` 冲击环/火花。
- **雷术师 `stormcaller`**：普攻覆盖 `damage 5`、`cooldown 0.75s`、`range 480`、`speed 520`、`hitRadius 7`、`lifetime 1.05s`，复用真实投射物普攻（`visual:'lightning'`，可被护盾/双刃格挡拦截、命中才结算、无跟踪）；原主动落雷区域已完全移除。技能 `lightningStep`：`cooldown 2.2s`、`initialCooldown 0.6s`、`blinkDistance 175`、`minLandingRatio 0.55`、`afterimageDuration 0.34s`。触发完全基于通用 `onDamaged` 钩子：仅当技能冷却就绪、伤害为实际非致命（`lethal=false`）、自身未被控制/抓取/钉住时，先承受本次伤害，再以远离攻击者方向为理想方向调用 `findTeleportLanding` 搜索合法落点（场景边界约束、不与对手重叠、优先满距离，非法则安全放弃），瞬移后消耗独立冷却 2.2s 并把速度/朝向转向离开方向；攻击者不存在/失效时取远离最近对手方向，无对手时取背向方向。致命一击直接跳过（先死亡，不会被事后瞬移取消）；被抓取/钉住时保持既有控制关系、不瞬移也不消耗冷却；已有弹道与状态不受影响。事件 `cast(phase:'blink')` + `lightningBlink` 连接起点与落点，角色绘制短暂残影、电弧与就绪提示，HUD 显示「雷闪就绪/冷却 x.xs」。
- **工程师 `engineer`**：`cooldown 3.0s`、`initialCooldown 0.8s`、`towerLifetime 6.2s`、`maxTowers 3`、`towerRadius 13`、`towerWeights { shoot: 0.5, heal: 0.25, trap: 0.25 }`（三塔共享活跃上限；部署时按顺序累计权重并用一次 `ctx.rng.next()` 抽取，不使用 `Math.random`，同种子部署序列可复现）。`shoot`：`damage 5`、`fireInterval 0.55s`、`fireRange 270`、`projectileSpeed 420`、`projectileRadius 5`、`projectileLifetime 1.7s`；`heal`：`amount 4`、`interval 0.8s`、`range 170`、`initialDelay 0.25s`、`radius 14`；`trap`：`layInterval 1.4s`、`initialDelay 0.4s`、`maxTraps 2`、`trapRadius 20`、`lifetime 4s`、`triggerRoot 0.6s`、`rootImmunity 1.8s`、`triggerCooldown 1.0s`、`leadTime 0.35s`。三种塔均为 `kind:'tower'` 的普通场地实体（`data.towerType = shoot|heal|trap`），统一**不可被攻击**（不设置 `maxHp/damageable`，菜单与 HUD 同步注明），归属 `sourceId/team` 隔离，按寿命/来源死亡/回合结束/重开统一清理。射击塔沿用自动瞄准开火（`turretFire` + `towerBolt` → `hit kind:'turret'`）；医疗塔只在己方工程师受伤且位于 170 范围内时结算，`ctx.heal` 自动钳制最大生命，满血时不产生治疗事件、计时保持待命，发出 `healPulse`；陷阱塔每 1.4s 在最近敌人速度提前量预测点（`leadTime 0.35`、场景边界钳制、同塔后续陷阱小幅错开）布置 `kind:'trap'` 场地实体，每塔最多 2 个活跃陷阱，触发困住主战敌人 0.6s（`trapRoot`：`control/preventsMovement/preventsSkills`）后立即 `removeField(reason:'triggered')` 消耗，同时给目标施加 1.8s `trapImmunity` 并让塔进入 1.0s 触发冷却，已处于 `trapRoot/trapImmunity` 的目标不会触发新陷阱，避免多陷阱衔接成永久控制。轮廓与标志颜色区分：射击塔=橙色八角炮塔/炮管，医疗塔=绿色圆角方形白十字/循环脉冲，陷阱塔=紫色六边形旋转捕兽夹/触发冷却弧，陷阱本体=紫色网/锁链/锯齿捕兽夹与寿命弧；`drawProjectile` 绘制 `towerBolt`。
- **反击武者 `counterpuncher`**：旧的持续架势减伤/蓄力字段与状态已删除。技能 `riposteStance`「瞬影反击」：`cooldown 3.0s`、`initialCooldown 1.4s`、`readyWindow 1.0s`（精确 120 个固定步）、`counterDamage 12`、`counterKnockback 200`、`counterBackGap 8`、`afterimageDuration 0.32s`。冷却归零后自动进入就绪窗口（`state.ready=true`、发出 `counterReady`、HUD「反击就绪 1.0s」、就绪呼吸环 + 剩余窗口进度环）；1 秒内未受击则关闭窗口、发出 `counterExpire` 并重新进入 3.0s 冷却。窗口内经 `onDamaged` 收到实际非致命敌对伤害时：**先**消耗 `ready` 与技能冷却（再处理后续多段伤害与双方反击递归），立即承受本次伤害；若自身被控制/抓取/钉住则保持控制关系不瞬移不反击；用 `resolveAttackOwner` 解析真实攻击来源（召唤物归因到归属主战角色），来源已死亡/失效则安全结束；否则以攻击者当前速度方向（速度近似为 0 时用其 `facing`）的背后为理想方向，通过 `findTeleportLanding` 在攻击者周围搜索不重叠、合法的落点（`counterBackGap 8`，优先正后方），落点无效则安全放弃不凭空伤害；瞬移后朝攻击者打出 12 点 `kind:'counterStrike'` 独立技能伤害并击退。窗口只触发一次、多段 DoT 只触发一次、致命一击因 `info.lethal` 直接跳过并正常死亡结算；嵌套反击导致死亡时由核心 `if (!target.alive) return actual` 防止重复死亡/覆盖归因。视觉含残影、瞬移后背后挥击弧光、就绪环与 HUD 冷却；普攻仍通过 `basicAttack` 覆盖保留 4 伤害 / 1.1s / reach 16 / 击退 120 的近战快拳。

**织网猎手 · 墙壁牵丝（旧圆形网陷阱已移除）**

- 触发与锚点：只有场景报告的真实墙壁反弹（速度法向分量反向）才触发；拐角同时碰两面墙、同一步的碰撞迭代/重复约束只创建一根；`wallCooldown = 0.3 s` 内新的撞墙不创建丝线。锚点取墙面与球心相切的真实接触点（如左墙 `(0, y)`），新撞墙时先固定上一根仍在拉出的丝线，再开始下一根。
- 拉出与上限：`maxLength = 320`（640 场地约一半边长），`minLength = 24`，`threadWidth = 4`，`lifetime = 6.5 s`（从创建计），`maxThreads = 6`（达到上限优先移除最旧丝线）。丝线活动端跟随织网猎手；达到最大长度后末端停在原地、整条丝线留在地图直到到期。过短（未达到 `minLength`）就被固定的无效丝线直接移除；所有端点均限制在场地内。
- 线段碰撞与伤害：使用通用解析线段扫掠 `sweepPointSegment`，以「目标半径 + 丝线半宽」对上一固定步到当前步的位移做连续检测，单步高速穿过也能命中；视觉主丝线端点与宽度和判定线一致（外层柔光仅为装饰）。命中敌方主球或可受击召唤物时通过 `ctx.dealDamage` 造成 `damage = 1` 点**技能伤害**（`attackType = 'skill'`、`kind = 'web'`，与普攻独立），并发出 `hit` 与 `webTrigger` 事件；丝线命中后保留至寿命结束，冷却结束后可再次触发。
- 减速与冷却：对主战目标施加/刷新 `webSlow`（`moveMultiplier = 0.7`，即移速降低 30%，`slowDuration = 1.2 s`）；同一所有者只保留一个同源 `webSlow` 并刷新持续时间，强度不叠乘。同一所有者对同一目标的丝线伤害共享 `hitCooldown = 0.8 s` 冷却（记录在各实体独立的 `state.hitCooldowns` 中），多根丝线同帧覆盖也只结算一次；不同目标、不同所有者的冷却互相独立。
- 敌我与控制：只遍历 `ctx.hostileTargets(owner)`，自身与己方可受击召唤物不受影响；镜像对战中按 `sourceId` 与各自 `state` 隔离丝线、锚点、命中冷却和减速来源。被眩晕/冻结/抓取等强制控制时暂停新建丝线，已创建丝线仍继续结算，冷却仍照常计时。
- 清理与表现：角色死亡、对战结束、超时或会话重开时，`FieldSystem` 与角色可选 `onBattleEnd` 钩子清空丝线、锚点、命中冷却与状态。外观包含墙面双层锚点结点、渐亮主丝线、移动端结点、命中白闪与沿丝线扩散的冲击环、临近消失 1 秒内的虚线/淡出脉动；HUD 提示改为「牵丝」与「最多 6 根 · 长 320 · 减速 30%」，菜单说明同步更新。
- 本机制把真实墙壁接触通知做成场景/物理与角色定义的可选通用接口，并用可复用的场地实体 + 线段扫掠实现，后续角色可直接复用同一套线段伤害/视觉约定。

### 5.4 通用普攻与可受击召唤物

**通用普攻（全部主战小球自动拥有）**

**定位与集中配置**

- `combat.basicAttack` 是近战模板与全局默认（`mode = 'melee'`、`damage = 4`、`cooldown = 0.65s`、`reach = 8`、`knockback = 0`）；`combat.rangedBasicAttack` 是远程模板（`mode = 'ranged'`、`damage = 2`、`cooldown = 1.1s`、`range = 480`、`speed = 500`、`hitRadius = 5`、`lifetime = 1.05s`、`maxBounces = 0`、`muzzleOffset = 2`、`lead = 1`）。`characters.<id>.basicAttack` 可按角色覆盖任意字段（含 `mode / visual / color / accent`），最终值仍集中在 `src/config/defaults.js`。
- 定位解析：`resolveBasicAttackConfig` 先按 `mode` 选模板（远程在内置模板上叠加 `rangedBasicAttack`），再合并角色覆盖；只有显式 `'ranged'` 才走远程，其余（包括未声明 `basicAttack` 的新角色/第三方角色）默认近战。当前 7 名近战均显式 `mode:'melee'`（`counterpuncher` 保留 `damage 4 / cooldown 1.1 / reach 16 / knockback 120`；其余为默认 4 / 0.65 / reach 8）；10 名远程显式 `mode:'ranged'` 并各自配置轻量视觉样式。
- 基础属性区间与约束：近战 HP 112–150（铁卫本轮按要求提升至 150，其余近战 112–130）、基础移速 285–325；远程 HP 88–100、基础移速 195–225。最低近战移速 285 ≥ 最高远程移速 225 × 1.2 = 270（实际高 26.7%）；最低近战 HP 112 ≥ 最高远程 HP 100 × 1.1 = 110（实际高 12%）。`maxHp` 与 `speed` 直接进入 `BattleSimulation.createFighters`（`hp = maxHp`、`baseSpeed = speed`、初始速度大小 = `baseSpeed`），不是仅用于 UI。

| 角色 | 定位 | 生命 | 基础移速 | 普攻参数（伤害 / 冷却 / 其他） |
| --- | --- | ---: | ---: | --- |
| `vampire` 吸血鬼 | 近战 | 120 | 300 | 4 / 0.65s / reach 8 |
| `lancer` 枪骑士 | 近战 | 122 | 300 | 4 / 0.65s / reach 8 |
| `guardian` 铁卫 | 近战 | 150 | 285 | 4 / 0.65s / reach 8（生命由 135 提升至 150） |
| `blade_dancer` 双刃舞者 | 近战 | 112 | 315 | 4 / 0.65s / reach 8 |
| `phantom` 幻影刺客 | 近战 | 112 | 325 | 4 / 0.65s / reach 8 |
| `web_hunter` 织网猎手 | 近战（控场） | 116 | 305 | 4 / 0.65s / reach 8 |
| `counterpuncher` 反击武者 | 近战 | 130 | 295 | 4 / 1.1s / reach 16 / 击退 120 |
| `magician` 魔术师 | 远程 | 96 | 215 | 2 / 1.1s / 射程 480 / 奥术弹 |
| `demolitionist` 爆破手 | 远程 | 94 | 210 | 2.5 / 0.52s / 射程 460 / 速度 460 / 半径 6 / 余烬小爆弹（接触后半径 28 小范围爆炸，basic 标记） |
| `poisoner` 毒药师 | 远程 | 90 | 215 | 1 / 1.1s / 绿色小毒弹（精确半伤规则，仅直接伤害） |
| `frost_mage` 冰术师 | 远程 | 90 | 210 | 2 / 1.1s / 小冰弹（不减速/冻结） |
| `stormcaller` 雷术师 | 远程 | 94 | 210 | 5 / 0.75s / 射程 480 / 速度 520 / 半径 7 / 雷弹（不落雷，可被拦截） |
| `boomeranger` 回旋猎手 | 远程 | 96 | 225 | 2 / 1.1s / 回旋盘（不返手） |
| `engineer` 工程师 | 远程 | 94 | 205 | 2 / 1.1s / 齿轮弹 |
| `cannoneer` 重炮手 | 远程 | 100 | 195 | 2 / 1.1s / 小炮弹（不爆炸/无后坐） |
| `magnetist` 磁力师 | 远程（中远程） | 96 | 220 | 2 / 1.1s / 磁极弹 |
| `swarmkeeper` 蜂群使 | 远程 | 90 | 215 | 1 / 1.1s / 蜂巢弹（精确半伤规则，不召唤蜂群） |

**近战普攻**

- 触发：在固定步的碰撞与场地实体更新之后统一扫描。主战小球与敌对主战球或可受击召唤物中心距离 ≤ 双方 `radius` 之和 + `reach`（近战默认额外触及 8，避免高速擦碰不触发）时，若自身未被眩晕/冻结/抓取等强制控制且 `basicCooldown <= 0`，自动发动一次近战普攻。每步每个攻击者最多触发一次，每次只对稳定选出的一个目标（主战球优先于召唤物，其次距离最近，再按列表顺序）结算一次；持续贴身不会每帧重复扣血，双方同时接触可同时各命中一次。
- 结算：统一走 `ctx.dealDamage`（`attackType = 'basic'`、`kind = 'basic'`），因此防御减伤（如铁卫旋盾 25% 乘数）、虚化闪避、生命夹紧等既有规则同样生效；普攻冷却独立于角色主动技能 `cooldown`，被控制时只是暂停发起，冷却仍继续计时。`entity.stats` 记录 `basicAttacks/basicHits/basicDamage`。

**远程普攻**

- 发射：每步在近战同一阶段扫描；若自身可行动、`basicCooldown <= 0` 且射程 480 内存在敌对目标（主战球优先于召唤物，其次最近），朝目标自动瞄准发射单个真实投射物；瞄准带目标当前速度的飞行时间提前量（`lead = 1`，可配置 0–2），仍可能被走位/撞墙躲开。生成位置为球心前方 `radius + hitRadius + muzzleOffset`，不改变自身速度、不产生后坐。
- 投射物：`kind = 'basic'`、`data.attackType = 'basic'`、`skillId = null`，速度 500、碰撞半径 5、寿命 1.05s、`maxBounces = 0`（撞墙直接销毁，不反弹）、命中首个敌对主战球或可受击召唤物后立即销毁（不穿透、不重复命中）。完整复用 `ProjectileSystem` 连续扫掠、`hostileTargets` 敌我判定与 `FieldSystem.interceptProjectile`——铁卫旋盾等既有护盾可拦截（`projectileBlock.kind = 'basic'`），拦截/未命中均不造成伤害。
- 冷却与统计：发射时 `basicCooldown = cooldown`、`stats.basicAttacks += 1` 并发出 `basicShot`；命中时发出 `hit`/`damage`（均带 `attackType='basic'`、`kind='basic'`、`projectileId`、`skillId=null`）并更新 `basicHits` 与实际 `basicDamage`。受控时不能发射新普攻（冷却仍计时），已发射弹道继续运动/命中。绝不额外生成通用贴身伤害；即使贴身也由真实投射物结算。
- 无技能效果：远程普攻只有直接伤害，不施加毒/减速/冻结/落雷，不生成炸弹/炮塔/蜂群/落雷区，也不抽牌或触发回旋/爆炸/后坐等角色主动技能逻辑（各角色技能测试已隔离普攻验证）。
- 通用小范围爆炸普攻：当角色 `basicAttack.impactRadius > 0`（当前为爆破手 28）时，远程普攻投射物接触首个敌对目标后仍按上述规则命中一次，同时以命中点为中心、`impactRadius + 候选半径 × 0.5` 为界对范围内其他敌对主战球/可受击召唤物各结算一次 basic 伤害，并发出 `basicExplosion`（带 `x/y/radius/color/attackType:'basic'`）；主目标不会重复受伤，己方/自身不受害；每次命中都会增加 `basicHits` 与实际 `basicDamage`。若投射物被护盾/格挡拦截，该步直接销毁，不会触发爆炸或伤害。爆破手、雷术师、蜂群使、毒药师的普攻参数由角色 `basicAttack` 覆盖，其余远程仍用模板（2 / 1.1s / 480 / 500 / 5）。
- 表现：远程普攻使用渲染器 `drawBasicProjectile` 通用安全分支，只读取投射物自身 `data`（缺失时回退 orb），**不调用角色专属 `drawProjectile`**，避免旧技能弹道绘制读取缺失字段崩溃；按 `visual` 与角色配色区分毒药师绿色小毒弹、雷术师小电光弹、冰术师小冰弹、魔术师奥术弹、重炮手小炮弹等，并配独立发射音效、命中火花/浮动数字与轨迹。

**控制、HUD 与定位展示**

- 普攻冷却独立于角色主动技能，被眩晕/冻结/抓取等强制控制时暂停发起（冷却继续计时）。`hit`/`damage`/`basicShot` 事件均带 `attackType: 'basic' | 'skill'`（技能为 `skill`）；远程普攻发射/命中/伤害事件与 `entity.stats` 均明确标记 `basic`。
- HUD 每个角色面板的普攻行显示 `近战普攻 4 · 0.65s` 或 `远程普攻 2 · 1.1s`（定位、伤害、独立冷却）与就绪/冷却/受控状态，悬停标题额外给出远程射程；角色下拉选项显示 `名称 · 近战/远程`，标题/说明包含该角色普攻伤害、冷却与射程；`getBasicAttackHud` 返回 `mode/roleLabel` 等字段，技能 HUD 保持原逻辑。
- 普通运动速度回复：`simulation.speedRecoveryRate = 2.5`（1/s）。碰撞或击退使速度大小低于基础速度时按比例回升到基础速度（只改速度大小、不改方向），高于基础速度的冲刺/击退不受削减；设为 0 可恢复纯无回复参数。该规则与基础移速差一起让高速近战能重新追上远程，同时保持球体弹性反弹风格与固定步可复现性。

**可受击召唤物（蜂群使蜜蜂首个接入）**

- `FieldSystem.spawn` 支持 `maxHp`（或 `damageable: true`）：召唤物拥有唯一 `field-N` 实例 ID、所有者 `sourceId/ownerId`、阵营 `team`（主球槽位）、位置、可视碰撞半径 `radius`、`maxHp/hp`、`alive` 与原有 `lifetime`。`ctx.damageTargets()` 返回主战角色 + 可受击召唤物，`ctx.hostileTargets(source)` 返回对 `source` 敌对的目标（主战角色在前、召唤物在后）；`ctx.isHostile` 禁止所有者/同阵营互相伤害。
- 命中方式：敌方近战普攻（4 伤害，两次击杀 6 HP 蜜蜂）与远程普攻投射物（2 伤害，三次击杀；沿途优先命中）均可击杀蜜蜂；卡牌、炮弹、炮塔弹等投射物通过 `ProjectileSystem` 的共享目标接口命中沿途最近的敌对可受击目标（同位置/同距离优先主战球）；旋转刀刃、回旋镖、炸弹爆炸、落雷区域、护盾盾击、突刺/突进、磁力场、牵丝丝线等范围/接触技能统一遍历 `ctx.hostileTargets`，沿用各自既有伤害规则伤害范围内的敌方蜜蜂，同时保留主球作为主动瞄准目标（`opponent()` 仍只指主战球）。抓取、控制状态、击退、减速/冻结/中毒等只适用于主战球的规则会跳过召唤物（`isMainFighter` / `StatusManager` 守卫）。
- 蜂群数值：`characters.swarmkeeper.skill.unitMaxHp = 6`，近战 4 点普攻两次击杀、蜂群使 1 点远程普攻需六次、模板远程 2 点普攻三次击杀（毒药师 1 点同理）；`maxSwarm = 4`、`spawnCount = 2`、`unitLifetime = 5.0`、`unitRadius = 7`、`unitSpeed = 265`、`stingInterval = 0.6`、`cooldown = 1.8` 保持不变，`stingDamage = 1.5`（原 3 × 0.5 精确半伤）。蜜蜂生命归零立即死亡、停止移动与蜇刺、从 `fieldsOf(ownerId, 'swarmUnit')` 数量统计与有效目标中移除，并发出 `summonDeath`（归因 `ownerId/killerId/attackType/kind`）与 `fieldRemove(reason: 'killed')`；寿命到期同样清理并发出 `fieldExpire(reason: 'lifetime')`。死亡不触发主战角色 `death` 或胜负结算；重新召唤仍受原技能冷却与上限约束。主球死亡、比赛结束、超时与重开统一清空所有召唤物与计时状态。
- 表现：蜜蜂受伤时白闪，头顶显示简洁小生命条（通用渲染器为所有 `damageable` 现场实体绘制），死亡时出现消散冲击环与火花并伴随轻微音效。

### 5.5 其余通用参数

| 参数（`src/config/defaults.js`） | 默认值 | 说明 |
| --- | ---: | --- |
| `simulation.fixedDt` | `1/120` | 固定模拟步长（秒） |
| `simulation.maxMatchTime` | `120` | 统一超时上限（秒） |
| `simulation.maxFrameDelta` | `0.05` | 单帧最多推进的真实时间 |
| `simulation.maxStepsPerAdvance` | `48` | 单帧最多模拟步数 |
| `simulation.ballRestitution` / `wallRestitution` | `1 / 1` | 球体弹性 / 墙面恢复系数 |
| `simulation.speedCapFactor` / `minSpeedFactor` | `1.5 / 0.35` | 速度安全上下限（相对基础速度） |
| `simulation.speedRecoveryRate` | `2.5` | 普通运动速度回复速率（1/s）：低于基础速度时逐步回升，不削减冲刺/击退；0 关闭 |
| `simulation.collisionIterations` | `3` | 球体碰撞/位置纠正最大迭代次数 |
| `battle.initialAimJitter` | `0.46` | 初始方向在“指向对手”基础上的 RNG 扰动（±rad） |
| `battle.steeringRate` | `0.6` | **新增的通用自动运动规则**：以有限角速度把速度方向轻微转向最近对手（rad/s），只改方向不改速度；设为 `0` 即纯台球轨迹 |
| `combat.basicAttack.mode` | `'melee'` | 全局默认定位；未声明 `basicAttack.mode` 的新/旧角色默认近战 |
| `combat.basicAttack.damage` / `cooldown` | `4 / 0.65` | 近战普攻伤害与独立冷却（秒）；角色可在 `characters.<id>.basicAttack` 覆盖 |
| `combat.basicAttack.reach` / `knockback` | `8 / 0` | 近战普攻额外触及（很短的基础触及，避免高速擦碰不触发）与仅对主战角色的击退强度 |
| `combat.rangedBasicAttack.damage` / `cooldown` | `2 / 1.1` | 远程普攻伤害与独立冷却（初始筛查后由 3 → 2，仍在建议区间 2–3） |
| `combat.rangedBasicAttack.range` / `speed` / `hitRadius` | `480 / 500 / 5` | 远程普攻射程、投射物速度、碰撞半径（逻辑单位） |
| `combat.rangedBasicAttack.lifetime` / `maxBounces` | `1.05 / 0` | 远程普攻寿命（秒）与反弹次数（0 = 撞墙销毁、不反弹、不穿透） |
| `combat.rangedBasicAttack.lead` / `muzzleOffset` | `1 / 2` | 自动瞄准提前量系数与枪口额外偏移 |
| `characters.swarmkeeper.skill.unitMaxHp` | `6` | 每只蜜蜂最大生命值（可受击召唤物） |
| `characters.guardian.maxHp` / `skill.damageTakenMultiplier` | `150` / `0.75` | 铁卫生命提升（原 135）与旋盾期间统一 25% 伤害减免（与既有减伤相乘叠加，盾失效立即结束） |
| `characters.swarmkeeper` / `characters.poisoner` 半伤 | 普攻 `1` / 蜇刺 `1.5`；普攻 `1` / 命中 `1.5` / 每层每跳 `0.75` | 由上一轮 2、3、1.5 等精确 ×0.5；冷却与其他机制不变，后续平衡不得改动 |
| `characters.lancer.skill` | `slashGap 45` / `thrustRange 175` / `slashDamage 9` / `thrustDamage 14` / `cooldown 1.7` | 近身弧斩 ≤45、中距突刺 45–175；射程外不消耗冷却 |
| `characters.blade_dancer.skill` | `triggerGap 55` / `damage 5` / `cooldown 1.3` / `interceptChance 0.3` / `guardRadius 40` | 错时双刃弧斩与待机 30% 拦截（每个飞行物只抽样一次） |
| `characters.demolitionist.basicAttack` / `skill` | `damage 2.5` / `cooldown 0.52` / `impactRadius 28`；`fuse 0.7` / `blastRadius 78` / `blastDamage 15` / `cooldown 2.4` | 连发小爆弹（basic 标记 + 范围爆炸）与黏着炸弹（跟随目标、0.7s 引爆） |
| `characters.stormcaller.basicAttack` / `skill` | `damage 5` / `cooldown 0.75` / `speed 520` / `range 480`；`cooldown 2.2` / `blinkDistance 175` | 真实雷弹普攻与受伤闪电瞬移（非致命实际伤害触发，消耗独立冷却） |
| `characters.engineer.skill` | `maxTowers 3` / `towerLifetime 6.2` / `towerWeights { shoot: 0.5, heal: 0.25, trap: 0.25 }` | 三塔权重部署；`shoot.damage 5 / fireInterval 0.55`、`heal.amount 4 / interval 0.8 / range 170`、`trap.maxTraps 2 / lifetime 4 / triggerRoot 0.6 / rootImmunity 1.8 / triggerCooldown 1.0`；三塔均不可被攻击 |
| `characters.counterpuncher.skill` | `readyWindow 1.0` / `counterDamage 12` / `cooldown 3.0` / `counterKnockback 200` | 1 秒反击就绪窗口、受击瞬移背后反击；旧的架势减伤/蓄力字段已移除 |
| `defaultMatch.seed` | `20261222` | 默认种子（该种子当前配置下：魔术师约 42.7 s 击倒吸血鬼，剩余约 21.9 生命） |
| `defaultMatch.fighterIds` | `['vampire','magician']` | 默认对战 |
| `ui.speeds` | `[0.5, 1, 2, 4]` | 播放速度档位 |

### 5.6 平衡性调参记录（同一组 240 个种子：1000–1239；仅吸血鬼 vs 魔术师）

> 说明：以下统计为**加入通用普攻与可受击蜂群之前**的记录，保留用于对比历史参数；本轮基础定位更新未重跑该 240 场口径（改用 5.7 的 280 场近战×远程交叉筛查）。当前默认种子 `20261222` 的吸血鬼 vs 魔术师结果为魔术师约 42.7 s 击倒吸血鬼（剩余约 21.9 生命）；历史 `reports/balance.*` 中的 49.4 s 记录对应旧参数。

所有数字均为真实无界面固定步模拟结果，可用下列命令复现：

```bash
# 原始参数基线（另存于 reports/balance-baseline.*）
node scripts/simulate.mjs --games 240 --seed-start 1000 \
  --label "原始参数基线（纯台球 · steering=0, fangLength=38, fanAngle=30）" \
  --set battle.steeringRate=0 --set characters.vampire.skill.fangLength=38 \
  --set characters.magician.skill.fanAngleDeg=30 \
  --out reports/balance-baseline.json --md reports/balance-baseline.md --quiet

# 中间配置（另存于 reports/balance-intermediate.*；对应 steering=0.6, fangLength=28, fanAngle=30）
node scripts/simulate.mjs --games 240 --seed-start 1000 \
  --label "中间配置（steering=0.6, fangLength=28, fanAngle=30）" \
  --out reports/balance-intermediate.json --md reports/balance-intermediate.md --quiet

# 最终配置 + 基线对比（npm run simulate 会执行等价命令）
npm run simulate
```

| 指标（240 场） | 原始参数基线 | 中间配置 | **最终参数** |
| --- | ---: | ---: | ---: |
| 吸血鬼胜率 | 2.92% | 57.50% | **49.17%** |
| 魔术师胜率 | 97.08% | 42.50% | **50.83%** |
| 平局 / 超时 | 0 / 0 | 0 / 0 | **0 / 0** |
| 平均时长（秒） | 67.17 | 42.55 | **41.15** |
| 中位时长（秒） | 65.91 | 41.46 | **40.63** |
| P10–P90（秒） | 48.18–87.88 | 32.61–54.26 | **30.26–52.64** |
| 20–90 秒占比 | 92.08% | 100.00% | **99.17%** |
| 场均咬合次数 | 4.67 | 7.95 | **7.48** |
| 卡牌命中率 | 30.34% | 53.45% | **55.15%** |
| 场均卡牌实际伤害 | 144.43 | 157.67 | **156.40** |
| 异常计数 | 0 | 0 | **0** |

**最终参数改动（相对需求给出的初始值）**：

1. `battle.steeringRate`：`0 → 0.6 rad/s`。原始纯台球轨迹下双方接触过少（场均咬合 4.67 次），魔术师以 97% 胜率主导且平均 67 秒；引入轻微自动转向后接触与观赏性提高。设为 0 可恢复纯台球。
2. `characters.vampire.skill.fangLength`：`38 → 24`。配合转向后降低咬合距离与频率，避免吸血鬼过强。
3. `characters.magician.skill.fanAngleDeg`：`30 → 24°`。收窄扇面提升卡牌命中稳定性，使魔术师在多种子区间内更稳定。

最终参数在额外抽查的种子段（5000–5239、20000–20239、90000–90239，各 240 场）中吸血鬼胜率分别约为 46.3%、44.2%、53.8%，均在 40%–60% 内；正式交付报告仍以 `reports/balance.*`（种子 1000–1239）为准。默认口径下无平局/超时；超时判定与清理逻辑由专门测试覆盖。

最终统计要点（`reports/balance.md`，种子 1000–1239，240 场全部击倒）：

- 吸血鬼：场均咬合 7.48 次，完整到期 6.97 次，吸血跳 28.87 次/场，吸血实际伤害 85.62/场，实际治疗 72.38/场。
- 魔术师：场均施法 24.58 次、抛牌 61.66 张、命中 34.01 次（命中率 55.15%），卡牌实际伤害 156.40/场；每张牌最多命中一次、最多反弹一次；自然过期 5.41 张/场、第二次撞墙销毁 20.71 张/场；点数 1–13 分布均匀（每点约 1111–1164 次）。
- 异常检查 0 项（检查范围见 `scripts/simulate.mjs` 与报告）。

调整数值的建议流程：

1. 编辑 `src/config/defaults.js`（或先用 `node scripts/simulate.mjs --set path=value ...` 做临时对比）；
2. 运行 `npm test` 确认规则与数值边界没有被破坏；
3. 用**同一组种子**重跑 240 场（`--out` / `--md` 另存），再与旧报告比较胜率、时长、技能触发和异常；
4. 最后更新 `reports/balance.*` 与 README 中记录。

### 5.7 基础定位与近战×远程交叉筛查

为验证「近战不再系统性吃亏、两类总体尽量 40%–60%」，新增轻量脚本 `npm run simulate:roles`（`scripts/role-balance.mjs`）：7 名近战 × 10 名远程全部 70 个配对，每对固定种子 `1000`、`2000`，每个种子交换先后手（P1/P2）各一场，共 **280 场**真实无界面固定步模拟（正方形场地、默认配置）。结果保存于 `reports/basic-role-balance.json`；调整前的初始筛查保留在 `reports/basic-role-balance-initial.json`。

| 指标（280 场） | 初始共享参数（远程普攻 3 伤害） | **最终共享参数（远程普攻 2 伤害）** |
| --- | ---: | ---: |
| 近战胜 / 胜率 | 114 / 40.71% | **124 / 44.29%** |
| 远程胜 / 胜率 | 166 / 59.29% | **156 / 55.71%** |
| 平局 / 超时 | 0 / 0 | **0 / 0** |
| 平均时长（秒） | 31.146 | **32.447** |
| 中位时长（秒） | 27.879 | **28.862** |
| P10–P90（秒） | 16.901–50.887 | **17.732–52.697** |

调参过程仅一次：初始筛查两类均已在 40%–60% 内，但近战 40.71% 贴近下限；按允许的远程共享普攻伤害区间 2–3，将 `combat.rangedBasicAttack.damage` 从 `3` 调到 `2`（其余共享普攻/移动/血量参数不变）后复测一次，近战升至 44.29%、远程 55.71%，仍满足两类 40%–60%。同一组种子与配置逐事件可复现。

**上一轮各角色跨类型胜率（即对全部异类型角色的胜率；近战各 40 场，远程各 28 场）**：

- 近战：铁卫 70.0%、吸血鬼 67.5%、反击武者 47.5%、幻影刺客 42.5%、枪骑士 40.0%、双刃舞者 25.0%、织网猎手 17.5%。
- 远程：蜂群使 96.4%、毒药师 89.3%、冰术师 78.6%、回旋猎手 75.0%、魔术师 64.3%、磁力师 64.3%、重炮手 64.3%、工程师 21.4%、爆破手 3.6%、雷术师 0.0%。

**仍明显的极端角色（本次不逐个重做技能，仅识别并记录）**：偏强（≥65%）为蜂群使、毒药师、冰术师、回旋猎手、铁卫、吸血鬼；偏弱（≤35%）为爆破手、雷术师、织网猎手、工程师、双刃舞者。基础普攻/射程/血量/速度已不再造成近战整体系统性劣势；这些差异主要来自各角色主动技能强度与命中方式，留待后续逐角色试玩调整。默认种子 `20261222` 的吸血鬼 vs 魔术师仍可在界面复现（当前配置为魔术师约 42.7 秒击倒吸血鬼，剩余约 21.9 生命）。

#### 5.7.1 本轮九角色技能重做后的固定种子复测（同一 280 场口径）

命令：`node scripts/role-balance.mjs --seeds 1000,2000 --label "九角色技能重做后轻量调参复测3" --out reports/role-balance-round9.json`（与 `npm run simulate:roles` 相同口径：7 近战 × 10 远程 × 2 种子 × 交换先后手 = **280 场**）。最终结果保存于 `reports/role-balance-round9.json`：

- 总体：近战 **149 胜（53.21%）** / 远程 **131 胜（46.79%）**，平局 0、超时 2；平均时长 36.074 s，中位 30.704 s，P10–P90 18.343–62.752 s；40%–60% 检查通过。
- 近战各角色跨类型胜率：吸血鬼 77.5%（未改动）、枪骑士 60.0%、铁卫 62.5%、双刃舞者 62.5%、幻影刺客 47.5%（未改动）、织网猎手 0.0%（未改动）、反击武者 62.5%。
- 远程各角色跨类型胜率：魔术师 46.4%（未改动）、爆破手 53.6%、毒药师 28.6%、冰术师 50.0%（未改动）、雷术师 21.4%、回旋猎手 67.9%（未改动）、工程师 46.4%、重炮手 64.3%（未改动）、磁力师 42.9%（未改动）、蜂群使 46.4%。
- 轻量调参记录（仅改本轮 9 名角色，不改共享模板与其他 8 名角色；蜂群使/毒药师只保持精确半伤规则）：
  1. 首次筛查（280 场）：近战 62.86% / 远程 37.14%；双刃舞者 92.5%、反击武者 82.5%、铁卫 75.0%、枪骑士 65.0% 偏强，工程师 17.9%、雷术师 21.4%、爆破手 39.3%（已从上一轮 3.6% 显著改善）。
  2. 第一次调参后：近战 53.57% / 远程 46.43%，但工程师因冷却/寿命/治疗与陷阱同时上调跳到 71.4%，偏强；双刃舞者仍 80.0%。
  3. 第二次调参后：近战 57.86% / 远程 42.14%；工程师回落至 28.6%，双刃舞者 77.5%、铁卫 72.5%、反击武者 67.5% 仍偏高。
  4. 最终（第三次）调参：收回工程师部分增益（保留随机三塔机制并让医疗距离 170/间隔 0.8/射击 5 伤害小幅生效）；双刃舞者弧宽 115°、弧长 55、每刃 5 伤害/周期 1.3s；铁卫盾击 5/间隔 0.8/冷却 3.5s（保留 150 生命与 25% 减伤）；反击武者反击 12/冷却 3.0s（保留 1 秒窗口）；雷术师雷弹 5/0.75s/速度 520/半径 7，瞬移 175/冷却 2.2s；枪骑士弧斩 9/冷却 1.7s、突刺 14/175；爆破手保持 2.5/0.52s 小爆弹与 15/0.7s/78 黏着炸弹；蜂群使与毒药师精确半伤数值未动。
- 结论：爆破手（3.6% → 53.6%）、工程师（21.4% → 46.4%）、枪骑士（40.0% → 60.0%）、铁卫/双刃舞者/反击武者从偏强回到 62.5% 左右；远程整体回到 46.79%。毒药师（28.6%）与蜂群使（46.4%）受强制半伤规则约束，雷术师（21.4%）受“纯远程普攻 + 被动位移、无主动爆发”定位与当前近战贴身环境限制，仍偏弱；吸血鬼（77.5%）、回旋猎手（67.9%）、织网猎手（0.0%）等未改动角色沿用旧数值，不在本轮调参范围。这些角色均留待后续真实试玩校准。

## 6. 扩展指南

### 6.1 新增角色（最短步骤）

1. 新建 `src/characters/echo.js`，实现 `CharacterDefinition`；
2. 在 `src/characters/registry.js` 的 `createCharacterRegistry()` 中 `registry.register(echoDefinition)`；
3. 如需在界面默认配置中覆盖数值，可在 `src/config/defaults.js` 的 `characters.echo` 下添加（可选，定义里的 `defaults` 已可独立工作）；定位默认近战，若想使用远程通用普攻，在 `defaults` 或集中配置里加 `basicAttack: { mode: 'ranged', visual?, color?, accent? }` 即可自动获得真实投射物普攻；
4. 刷新页面：角色下拉菜单自动出现；运行 `npm test`，并写一条测试（可参考 `tests/extensibility.test.mjs`）。

最小可运行示例（与测试中的临时角色同构，略去绘制细节）：

```js
// src/characters/echo.js
export const echoDefinition = {
  id: 'echo',
  name: '回响哨兵',
  title: '扩展示例角色',
  description: '每 0.9 秒朝对手发射一枚回响弹。',
  color: '#5fe3a1',
  accent: '#d8fff0',
  defaults: {
    maxHp: 80, radius: 22, speed: 220, mass: 1,
    skill: { id: 'echoPulse', name: '回响脉冲', cooldown: 0.9, initialCooldown: 0.25,
             damage: 5, projectileSpeed: 360, lifetime: 2.2, maxBounces: 1 }
  },
  getInitialCooldown(cfg) { return cfg.skill.initialCooldown; },
  getCooldownDuration(cfg) { return cfg.skill.cooldown; },
  createState() { return { pulses: 0 }; },        // 每个实体独立
  update(ctx, self) {
    if (ctx.isSkillBlocked(self) || self.cooldown > 1e-9) return;
    const enemy = ctx.opponent(self);
    if (!enemy) return;
    const s = self.config.skill;
    const angle = Math.atan2(enemy.y - self.y, enemy.x - self.x);
    self.state.pulses += 1;
    ctx.emit('cast', {                            // 可选：让 HUD 抽牌行显示本次技能信息
      entityId: self.id, characterId: self.characterId, skillId: s.id, label: s.name,
      count: 1, ranks: [s.damage], cards: [{ rank: 1, high: false, damage: s.damage }]
    });
    ctx.spawnProjectile({                         // 通用投射物：命中/伤害/寿命/反弹全由核心处理
      kind: 'echoOrb', sourceId: self.id,
      x: self.x + Math.cos(angle) * (self.radius + 4),
      y: self.y + Math.sin(angle) * (self.radius + 4),
      vx: Math.cos(angle) * s.projectileSpeed, vy: Math.sin(angle) * s.projectileSpeed,
      speed: s.projectileSpeed, hitRadius: 5, offsets: [0], wallRadius: 5,
      lifetime: s.lifetime, maxBounces: s.maxBounces,
      damage: s.damage, data: { skillId: s.id }
    });
    self.cooldown = s.cooldown;
  },
  draw(ctx, ball, view) {
    // ctx 已平移到球心；在 (0,0) 附近用 Canvas 2D 绘制外观即可。
    // 球心生命值、冷却环、控制标签由通用渲染器负责。
  }
};
```

```js
// src/characters/registry.js（片段）
import { echoDefinition } from './echo.js';
// createCharacterRegistry() 内：
registry.register(echoDefinition);
```

HUD 自动获得：名称、P1/P2 槽位、生命条、技能名、由 `getCooldownDuration` 推导的冷却状态，以及通用普攻行（定位 + 伤害 + 独立冷却，无需角色实现）；角色选择菜单自动标注 `名称 · 近战/远程` 并在标题/说明给出普攻摘要；若角色发出 `cast` 事件且带有 `cards[{rank, high, damage}]`，HUD 抽牌行会显示点数 chips。新角色默认自动获得近战通用普攻（4 伤害 / 0.65s / reach 8），可选在 `defaults.basicAttack` 覆盖数值或声明 `mode: 'ranged'` 切换为远程模板。

### 6.2 新增技能

技能就是角色 `update(ctx, self, dt)` 中的行为；普攻由核心通用机制自动提供，角色无需重复实现。最短步骤：

1. 在 `defaults.js` 的 `characters.<id>.skill` 中加入新参数；
2. 在角色 `update` 中使用通用 API：`ctx.applyStatus/applyControl`（控制、持续伤害、抓取）、`ctx.spawnProjectile`（投射物；可带 `onHit(ctx, projectile, target, hitPoint)` 自定义命中效果）、`ctx.dealDamage`、`ctx.heal`、`ctx.emit`；
3. 若新技能需要专属粒子或音效，在 `src/rendering/effects.js` 的 `handleEvent` / `src/rendering/audio.js` 的 `playEvent` 中按 `hit.kind` 或新事件类型增加分支（不修改核心）；
4. 在 `tests/` 增加触发、冷却、控制、清理、数值可配置与种子复现测试。

示例：带周期结算与到期释放的状态：

```js
ctx.applyControl(self, target, {
  type: 'mark', label: '回响印记', duration: 1.0, preventsMovement: false, preventsSkills: false,
  tickInterval: 0.25, ticksTotal: 4,
  data: { sourceId: self.id },
  onTick(tickCtx, status, victim, source) {
    tickCtx.dealDamage(source, victim, 2, { kind: 'mark', skillId: 'markSkill' });
  },
  onExpire(expireCtx, status, victim, source) { /* 到期效果 */ },
  onRemove(removeCtx, status, victim, source, reason) { /* 清理运行时引用（含 death/end/manual） */ }
});
```

### 6.3 新增场景（最短步骤）

1. 新建 `src/arenas/ring.js`，实现 `ArenaDefinition`；
2. 在 `src/arenas/registry.js` 的 `createArenaRegistry()` 中 `registry.register(ringArena)`；
3. 刷新页面：场景下拉菜单自动出现；核心会自动调用你的出生点、边界、投射物边界与 `update` 钩子；`tests/extensibility.test.mjs` 提供了可运行的圆形场景范例。

```js
// src/arenas/ring.js（骨架）
export const ringArena = {
  id: 'ring', name: '回音圆场', description: '测试用圆形边界场景',
  width: 640, height: 640, defaults: { width: 640, height: 640 },
  spawnPoints: [{ x: 150, y: 320 }, { x: 490, y: 320 }],
  getSpawnPoints(count, rng, arenaConfig) { /* 返回 count 个合法出生点 */ },
  constrainBall(ball, radius, context) {
    // 若球越界：修正位置、按法线反射速度（可乘 context.restitution）；返回是否发生碰壁
    // 例：圆心限制在半径 R 内：dist <= R - radius；越界则拉回并反射法向速度
    return false;
  },
  constrainProjectile(projectile, context) {
    const margin = projectile.wallRadius ?? projectile.hitRadius ?? 0;
    // 同上，按 margin 修正投射物；返回是否发生反弹（核心负责计数/销毁）
    return false;
  },
  update(ctx, dt) { /* 可选：地形/危险区/环境计时等固定步钩子；通过 ctx.dealDamage/applyStatus 影响角色 */ },
  drawBackdrop(ctx, view) { /* 场景背景；view = {width,height,time,fxTime,finished,result} */ },
  drawForeground(ctx, view) { /* 可选前景/边框 */ }
};
```

说明：核心仅通过 `ctx.constrainEntity` 在抓取贴边摆放时请求场景边界，因此圆形/凸形场景的边界逻辑只需写在 `constrainBall` 中。非正方形逻辑尺寸目前会被渲染器按画布比例映射（球体在非等比坐标下会拉伸），正式场景请保持 `width === height`，或后续在渲染层加入视口适配。

### 6.4 接口扩展性测试

`tests/extensibility.test.mjs` 在测试进程内创建**独立的**角色/场景注册表，临时注册：

- `echo`（回响哨兵）：独立状态、单发投射物、冷却与 HUD；
- `ring`（回音圆场）：圆形边界、出生点、`update` 钩子、背景/前景接口、圆形边界下抓取摆放。

测试验证 `buildMenuOptions` 菜单自动包含 `echo` / `ring`（`echo` 未声明定位时默认近战），核心能完成对局并保持圆形边界、抓取接触距离与清理；同时默认注册表保持为 17 名正式角色/1 个正式场景，不被测试内容污染。

## 7. 配置速查（所有可调参数）

完整列表见 `src/config/defaults.js`。需求中特别要求可配置的项目均已覆盖：

- 吸血鬼：`controlTime`、`drainRatio`、`drainInterval`、`healMultiplier`、`cooldown`、`fangLength`，以及 `fangBaseOffset`、`fangSpread`、`fangTipSpread`、`fangHitRadius`、`fangTurnRate`、`holdDistance`、`releaseSpeed`、`maxHp/radius/speed/mass`。
- 魔术师：`countMin/countMax`、`rankMin/rankMax`、`baseDamage/highRankThreshold/highRankBonus`、`cardSpeed`、`fanAngleDeg`、`cardBounces`、`cardLifetime`、`castInterval`、`initialCooldown`，以及 `cardWidth/cardHeight/hitWidthScale/wallClearanceScale/spinAmplitude/spinSpeed/revealDuration`、`maxHp/radius/speed/mass`。
- 15 名新角色：技能冷却/初始冷却、伤害、持续时间、数量上限、速度、半径、击退、减速/冻结/叠毒/护盾/三塔/蜂群/牵丝等参数全部在 `src/config/defaults.js` 对应条目中，可逐字段覆盖。本轮 9 名重做角色的完整最终参数见 5.3.1 与 5.5 表。
- 织网猎手（墙壁牵丝）：`characters.web_hunter.skill` 下的 `maxLength`、`lifetime`、`maxThreads`、`wallCooldown`、`minLength`、`damage`、`slowMultiplier`、`slowDuration`、`hitCooldown`、`threadWidth`、`color`，以及 `id/name` 均可集中覆盖；旧 `trap* / maxTraps / placementDistance / armTime` 已移除。
- 通用：`fixedDt`、`maxMatchTime`、帧钳制/最大步数、恢复系数、速度上下限与 `speedRecoveryRate`、初始方向扰动、自动转向速率、速度档位与默认对局。
- 通用普攻与召唤物：`combat.basicAttack.mode/damage/cooldown/reach/knockback`（近战默认）、`combat.rangedBasicAttack.mode/damage/cooldown/range/speed/hitRadius/lifetime/maxBounces/muzzleOffset/lead`（远程模板）、`characters.<id>.basicAttack`（角色覆盖，含 `mode/visual/color/accent`，如反击武者 1.1s/16/120）、`characters.swarmkeeper.skill.unitMaxHp`（蜜蜂 6 HP）；任何 `spawnField` 传入 `maxHp`/`damageable` 即可复用可受击召唤物机制。

## 8. 测试与验收

### 8.1 自动化测试（已执行）

命令：`npm test`  
结果：**105 项全部通过**（约 2.9 秒；Node 24.24.0，Windows）。测试脚本使用 `node --test --test-isolation=none "tests/*.test.mjs"`：在当前受限工作区中，Node 测试运行器默认会为每个测试文件 `spawn` 带管道的子进程并触发 `EPERM`，因此改为同进程顺序执行（仍使用标准 `node:test` 断言与测试报告）。测试文件会自行恢复被临时替换的全局对象。针对既有技能的测试在受新的远程普攻、半伤数值或本轮重做机制影响处，已将陈旧断言改为新真实要求（例如反击武者旧架势/蓄力、雷术师旧落雷区域、工程师旧单炮塔参数、双刃舞者旧环绕刀刃、铁卫 135 生命等），并在需要时隔离通用普攻（将对应角色临时 `basicAttack.damage = 0`），未跳过或掩盖真实故障。

| 文件 | 项数 | 覆盖重点 |
| --- | ---: | --- |
| `tests/rng.test.mjs` | 5 | 同种子序列一致、范围/边界、seed 0 与最大 32 位、种子解析拒绝非法值、随机新种子 |
| `tests/physics.test.mjs` | 9 | 四面墙/角落反弹、恢复系数、等质量/斜碰动量与动能守恒、重叠分离与完全重合、连续扫掠、转向、速度上下限 |
| `tests/projectiles.test.mjs` | 7 | 50000 速度单步反穿透、胶囊近似、寿命、`maxBounces=1/0`、单张牌最多一次伤害、正方形与无边界场景 |
| `tests/vampire.test.mjs` | 8 | 尖牙几何/视觉与命中同源、立即唯一控制与接触距离、4 跳 12%/0.2 s 间隔、实际伤害治疗、满血夹紧（按 120 maxHp）、目标剩余生命不足时死亡清理、冷却阻止重咬、普通接触改为通用普攻结算、全部参数可配置（技能用例隔离普攻） |
| `tests/magician.test.mjs` | 10 | 伤害公式（4 / +2）、首次 0.8 s 与 1.6 s 周期、RNG 数量/点数覆盖与复现、范围可配置、扇形/速度/牌面数据、控制暂停施法与既有卡牌持续飞行、剩余冷却恢复/归零当步恢复、寿命精确、每牌单次伤害/单次反弹/自然过期/撞墙销毁（技能用例隔离远程普攻投射物） |
| `tests/session.test.mjs` | 11 | 同种子事件级复现、不同分帧/1× 与 4× 同结果、30 个种子逐固定步不变量、超时胜负与平局、超时清理、超时中断咬合、HP 守恒/夹紧、伤害治疗 API、开始/暂停/继续/速度/帧钳制、重开清理抓取/卡牌/计时器/事件游标、结束后停止与非法重开不破坏当前局、镜像内战、默认种子完整观战 |
| `tests/extensibility.test.mjs` | 4 | 临时角色与场景注册、自动菜单、核心驱动临时技能/投射物/HUD、圆形场景边界与钩子、圆形贴边抓取摆放 |
| `tests/server.test.mjs` | 2 | 首页/脚本/样式/配置 200、MIME/安全头/HEAD、404/405、编码目录穿越 403、非法编码/空字节 400 |
| `tests/ui.test.mjs` | 6 | 时间/生命/数值格式、HUD 技能四态、菜单辅助（角色选项标注近战/远程与普攻摘要）、index.html 与 app.js 元素 id 一致、离线/零外部导入/零第三方依赖、CSS 花括号与关键响应式规则 |
| `tests/app-smoke.test.mjs` | 1 | **真实 `index.html` + 假 DOM/Canvas 环境**实际执行 `ArenaApp` 初始化、HUD 同步（120/96 初始生命与近战/远程普攻行）、rAF 帧循环、抽牌 chips、暂停/继续、4× 倍速、镜像、随机/手动/非法种子、静音、纯观战与 Esc/S/M/R/空格快捷键、结算面板、再战及重开清理 |
| `tests/roster-smoke.test.mjs` | 5 | 17 名角色注册与配置覆盖；15 名新角色对木桩/镜像完赛与结束时清理；护盾拦截、虚化闪避、反击武者 1 秒就绪受击瞬移反击与通用普攻覆盖、毒层上限、冻结冷却、工程师共享塔上限/寿命/开火、蜂群/牵丝上限与寿命、回旋镖双段命中、磁极交替、雷术师受伤闪电瞬移；新角色在真实页面的镜像切换与 Canvas 渲染配对 |
| `tests/basic-attack.test.mjs` | 12 | 定位集中配置（7 近战/10 远程、默认近战、模板与角色/全局覆盖）；近战 4 伤害/0.65s/短触及/贴身去重；远程真实投射物飞行、发射只计攻击次数、命中才更新统计、1.1s 独立冷却与射程；贴身仍只走投射物；眩晕/抓取暂停发起但旧弹道继续；自动瞄准优先主战球、沿途命中敌方召唤物、友方不误伤；护盾拦截；远程普攻不附带任何技能效果；生命/速度区间与 20%/10% 约束、真实初始化与速度回复；事件统计/HUD 分离；普攻投射物安全渲染分支（不调用技能 `drawProjectile`、缺数据回退）；近战稳定选目标与召唤物归属 |
| `tests/summon-bee.test.mjs` | 5 | 蜜蜂唯一 ID/归属/阵营/半径/6 HP、敌方普攻两次击杀与清理、死亡不判胜、蜇刺归因与冷却重召；寿命到期清理；卡牌等投射物命中敌方召唤物且不误伤己方/主球优先；枪骑士弧斩/双刃舞者弧斩/回旋镖等技能伤害蜜蜂；镜像蜂群使所有权与友伤隔离（半伤后普攻 1）、主球死亡与重开清理召唤物 |
| `tests/round2-characters.test.mjs` | 9 | 本轮高风险重做定向/参数化测试：蜂群使/毒药师精确半伤与小数显示；枪骑士近斩/中距突刺/超距不就绪消耗/未命中不扣血/控制中断；铁卫 150 生命、旋盾 25% 减伤对普攻/技能/DOT/叠加状态、盾失效立即结束与投射物拦截；双刃舞者错时弧斩、单刃单轮单次伤害、待机每个飞行物仅一次 30% 判定且攻击时不抽样、非敌对不抽样；爆破手小爆弹 basic 标记/范围伤害/统计/护盾拦截与黏着炸弹跟随/延时/目标消失安全引爆；雷术师雷弹普攻、受伤闪电瞬移（距离/冷却/残影/弹道继续/墙角/无攻击者/抓取/致命不触发）；工程师三塔权重（seeded RNG 可复现）、共享上限 3、射击/医疗（仅受伤/不越界/间隔）/陷阱（数量/寿命/定身 0.6s/消耗/免疫防永久控制）；反击武者 1 秒窗口精确时长、受击瞬移背后反击、单窗口/多段只触发一次、召唤归属、失效来源/抓取/致命安全、双方同时就绪递归终止；9 角色描述与 HUD 真实状态 |
| `tests/web-hunter.test.mjs` | 11 | 墙壁牵丝集中默认参数与旧陷阱参数移除；真实撞墙回调（接触点/法线/对象/时间、非反弹不触发、同步/冷却去重、拐角一根）；锚点拉出/最大长度固定/寿命清理；数量上限移除最旧与旧丝线固定；高速穿越线段伤害与 30% 减速、同一目标 0.8s 冷却、命中后保留重复触发、减速仅刷新；多丝线共享冷却；敌我识别（主球/召唤物）；控制暂停新建但旧丝线继续生效；镜像所有权隔离；死亡/超时/重开清理锚点、丝线、命中冷却与状态 |

> 假 DOM/Canvas 冒烟测试能发现脚本引用、事件流、渲染调用、UI 状态同步与结算清理问题，但**不能替代真实浏览器的布局、绘制与音频听感验收**。

### 8.2 构建

`npm run build`：校验通过；产物在 `dist/`（`index.html`、`styles.css`、`src/**`，共 45 个文件，约 448.0 KB），构建脚本校验每个相对 `import` 与 HTML 引用均存在。`npm run preview` 用同一个静态服务器从 `dist/` 启动；已用该服务器实际请求 `dist/` 的首页、`src/main.js`、`styles.css`，均返回 200 且无外部脚本引用。

### 8.3 批量模拟（历史口径保留；新增近战×远程交叉筛查）

以下为**加入通用普攻与可受击蜂群之前**执行的 240 场吸血鬼 vs 魔术师记录，保留在 `reports/` 供历史对比；`npm run simulate` 仍可重跑该口径，但本轮基础定位验收使用下面的 `npm run simulate:roles`。

命令：`npm run simulate`（= `node scripts/simulate.mjs --label 最终参数 --compare reports/balance-baseline.json --out reports/balance.json --md reports/balance.md`）  
结果：240 场，种子 1000–1239，**吸血鬼 118 胜（49.17%）/ 魔术师 122 胜（50.83%）**，平局 0、超时 0、击倒 240；平均时长 41.15 s，中位 40.63 s，P10–P90 30.26–52.64 s，20–90 秒内 238 场（99.17%）；异常 0 项；运行约 1.9 s。完整统计、参数、与基线对比见 `reports/balance.md`（JSON 见 `reports/balance.json`）。

**上一轮基础定位交叉筛查**：命令 `npm run simulate:roles`（= `node scripts/role-balance.mjs`），70 配对 × 固定种子 1000/2000 × 交换先后手 = **280 场**，结果 **近战 124 胜（44.29%）/ 远程 156 胜（55.71%）**，平局 0、超时 0；平均时长 32.447 s，中位 28.862 s，P10–P90 17.732–52.697 s；初始共享参数（远程普攻 3 伤害）筛查为近战 40.71% / 远程 59.29%，仅调整 `combat.rangedBasicAttack.damage: 3 → 2` 后复测一次，其余共享参数未再调整。完整参数、70 配对与角色统计见 `reports/basic-role-balance.json`；调整前结果见 `reports/basic-role-balance-initial.json`。

**本轮九角色重做后轻量交叉筛查（已执行）**：命令 `node scripts/role-balance.mjs --seeds 1000,2000 --label "九角色技能重做后轻量调参复测3" --out reports/role-balance-round9.json`，同一 280 场口径。最终结果 **近战 149 胜（53.21%）/ 远程 131 胜（46.79%）**，平局 0、超时 2；平均时长 36.074 s，中位 30.704 s，P10–P90 18.343–62.752 s；40%–60% 检查通过。三次轻量调参过程、各角色最终胜率与偏强/偏弱名单见 5.7.1 与 `reports/role-balance-round9.json`。

### 8.4 浏览器验收（受限，未执行）

`npm run verify:browser` 已实现完整流程：启动本地开发服务器 → 无头 Chrome/Edge/Chromium（CDP）→ 桌面 1440×1080：检查初始化、默认匹配、暂停/继续、2×/4× 速度、手动/非法种子、镜像对战、静音、纯观战与 Esc、4× 完整结算、再战；手机 390×844：无横向溢出、画布等比、HUD 同屏、触控高度、暂停/继续；构建产物预览冒烟；控制台异常收集；截图写入 `reports/screenshots/`，报告写入 `reports/browser-verification.json`。

**本环境实际结果：未通过启动阶段（浏览器验证不可用）。**

- Chrome 159 无头启动在 Crashpad 阶段报 `OpenProcess: 拒绝访问 (0x5)` 并自行退出（`code=4294930433`，即 `0xFFFF7001`）；附带 `--disable-crash-reporter --disable-breakpad --disable-crashpad` 仍无效。
- 尝试 `--no-sandbox` 后进一步报 `mojo platform_channel Check failed: 拒绝访问 (0x5)`（沙箱禁止命名管道）。
- Edge 159 启动器立即返回、未产生 DevTools 端口；未找到 Playwright/Puppeteer 浏览器缓存或其它可用浏览器。
- 因此 `reports/browser-verification.json` 记录 `ok: false`、`checks: []`、失败原因；**未生成真实浏览器截图**，音效也未实际听验。

在普通 Windows 桌面环境请运行 `npm run verify:browser` 完成真实浏览器验收（脚本会覆盖该报告并生成截图）。手动验收清单：

1. `npm run dev`，打开输出的本机地址；确认默认自动开局、场地居中、HUD/血条/冷却/抽牌动画/血线/浮动数字可见；
2. 依次测试暂停/继续、0.5×/1×/2×/4×、重新开始、随机新种子、手动种子（含非法输入）、角色切换（含魔术师 vs 魔术师、吸血鬼 vs 吸血鬼）、场景下拉、静音、纯观战（`S` 进入、`Esc` 退出）；
3. 等待一局结束，确认结果面板、超时/击倒文案、再战与换种子再战；刷新页面确认默认对战；
4. DevTools 设备模式切到 390×844（如 iPhone 12/13/14）：确认无横向滚动、画布正方形、HUD 两角色同屏、按钮可点、纯观战可用；
5. 用种子 `20261222` 验证默认对局可复现（种子固定，界面可手动输入）；角色定位筛查可用 `npm run simulate:roles` 复现 280 场 `reports/basic-role-balance.json`。

### 8.5 实际启动服务器记录

开发服务器已实际启动并通过本机 HTTP 请求验证：`GET /`（200，HTML 含画布与入口脚本）、`/src/main.js`、`/styles.css`、`/src/config/defaults.js` 均 200 且 MIME 正确；`/missing`、目录、编码 `..` 穿越、`%00`、非法编码分别返回 404/403/400；`POST` 返回 405。静态服务器只绑定 `127.0.0.1`，不访问外部网络。

## 9. 已知限制与后续建议

1. **真实浏览器视觉/交互验收与截图在当前环境缺失**：受工作区沙箱对 Chromium Crashpad/命名管道的限制，`verify:browser` 无法启动；CSS 布局、Canvas 实际渲染细节、字体回退与音频听感需要按 8.4 的清单在普通桌面浏览器中人工确认。假 DOM 冒烟只能验证逻辑与调用路径。
2. **HUD 固定为两名角色**：核心支持 `fighterIds.length ≥ 2`，扩展角色/场景注册表与事件均通用，但界面的两个 HUD 槽位、结果面板与默认选择器按 2 人对战布局；未来 >2 人混战需要扩展 HUD 容器与胜负规则展示。
3. **正式场景仅正方形**：圆形等非矩形场景由测试验证核心契约与抓取摆放，但渲染器默认按画布比例映射逻辑坐标，未针对非正方形/带障碍地图提供正式美术与视口适配。
4. **自动转向是新增通用规则**：`battle.steeringRate = 0.6` 让球体在反弹/碰撞之间轻微转向最近对手，以提高观战节奏并改善平衡；它不是需求显式给出的规则，已在配置与 README 中公开，设为 0 即纯台球。若坚持纯台球，可设 `0` 并重新调参（原始基线已显示纯台球下魔术师 97% 胜率）。
5. **镜像对局可能超时**：吸血鬼内战因双方均能吸血回复，部分种子会打满 120 秒按剩余生命判定（例如种子 1000：P2 以 100:88 超时胜）；界面会明确显示超时判定。镜像对局不纳入 240 场主平衡统计。
6. **音频**：仅程序合成，无音量滑杆/音色切换；浏览器首次用户手势前不能发声；本环境未实际试听音量与听感。静音状态不持久化。
7. **无持久化与导出**：种子、角色、场景、静音、纯观战不写入存储；无对局录像/导出、无回放文件；纯观战模式用于录屏，但本身不录屏。
8. **构建不压缩/不转译**：`dist/` 为原始 ES Modules 拷贝，需要支持 ES2022、Canvas 2D、Web Audio、ES Modules 的现代浏览器；不支持 IE。测试命令依赖 `--test-isolation=none`，需要 Node 22.8+。
9. **投射物碰撞形状为近似**：卡牌用沿速度方向的三个采样圆近似 22×32 矩形/胶囊，旋转自旋仅用于视觉摆动，不参与碰撞朝向；与需求允许的「矩形或与视觉匹配的近似碰撞形状」一致。
10. **同帧事件特效时间**：一帧内多步模拟产生的事件在帧末一起生成特效并共享视觉时钟出生时间；暂停时冻结；在 4× 倍速下浮动数字/粒子寿命按模拟倍速加快，属于观战表现取舍。
11. **九角色重做后的平衡仍为初版调参**：本轮按需求重做了 9 名角色，并用同一 280 场口径做了三轮轻量调参；最终近战 53.21% / 远程 46.79%。本轮改动角色中枪骑士 60.0%、铁卫 62.5%、双刃舞者 62.5%、反击武者 62.5% 略高但可接受；工程师 46.4%、爆破手 53.6%、蜂群使 46.4% 居中；毒药师 28.6% 受强制精确半伤规则限制；雷术师 21.4% 仍明显偏弱（纯远程普攻 + 被动位移、无主动爆发，在近战贴身环境下伤害窗口有限），后续可在不违反当前需求的前提下试玩校准（例如调整普攻/闪避参数或地图节奏）。未改动的 8 名角色沿用旧数值，仍有吸血鬼 77.5%、回旋猎手 67.9% 偏强与织网猎手 0.0% 偏弱，不在本轮授权改动范围。真实浏览器观战/音频听感仍受第 8.4 节环境限制未人工验收。
12. **通用普攻与可受击杀蜜蜂的平衡记录**：近战默认 4 伤害 / 0.65s / reach 8，远程默认 2 伤害 / 1.1s / 射程 480 / 速度 500 / 半径 5 / 寿命 1.05s；爆破手、雷术师、蜂群使、毒药师按需求单独覆盖普攻（2.5/0.52s 小爆弹、5/0.75s 雷弹、1 点蜂巢弹、1 点毒弹）；蜜蜂 6 HP（近战两击、蜂群使/毒药师 1 点需六击、模板远程 2 点三击）。`reports/role-balance-round9.json` 是本轮九角色重做后的 280 场轻量复测结果；`reports/basic-role-balance.json` 是上一轮基础定位筛查；`reports/balance.*` 仍是加入通用普攻与蜂群之前的历史 240 场吸血鬼 vs 魔术师统计。蜂群使以外的可受击召唤物尚未加入正式角色（工程师三塔统一为不可被攻击场地实体），但 `FieldSystem.spawn({ maxHp })` 与 `ctx.hostileTargets / damageTargets / isHostile` 已提供通用接入点。
13. **定位与共享参数边界**：`basicAttack.mode` 是唯一通用定位字段，旧角色/第三方角色未声明时默认近战；远程模板的 `damage/cooldown/range/speed/hitRadius/lifetime` 与移动 `speedRecoveryRate` 为共享参数，若后续为单个角色改 `basicAttack` 覆盖，会叠加在模板上。`speedRecoveryRate` 只把低于基础速度的普通运动逐步拉回基础速度，不改变方向、不削减冲刺/击退，也不是额外位移；设为 0 可关闭。基础移速差在初始化与每步运动/碰撞中真实生效，但角色技能（冲刺、减速、控制、护盾等）仍按各自既有实现运行。

## 10. 原创与素材

- 游戏名「BALL 自动战斗竞技场」、角色设计「吸血鬼 · 血之咬合」「魔术师 · 命运之牌」、界面与美术均由本项目代码原创实现。
- 全部视觉由 Canvas 2D 与 CSS 绘制（无图片、无图标字体、无外部字体；UI 符号与下拉箭头为 Unicode/内联 SVG data URI）。
- 全部音效由 Web Audio 振荡器、噪声缓冲与滤波器实时合成（无音频文件）。
- 无第三方依赖、无外部 CDN、无网络请求；相同种子与配置可逐事件复现同一场对战。
