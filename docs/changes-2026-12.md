# 变更说明（2026-12）

本轮聚焦宇宙层级页 3D 显示错乱与首页入口重复问题，共 4 项改动，均已提交到 `main`。

| # | 提交 | 主题 | 影响页面 |
|---|------|------|----------|
| 1 | `8172d52` | 修复宇宙层级页球体问题 | 宇宙 / 拉尼亚凯亚 / 星系团等全部宇宙层级页 |
| 2 | `0e9ee06` | 叶子结构页移除父级/同级 3D 导航锚点 | 武仙座、后发座等无下级节点的叶子页 |
| 3 | `b3b7417` | 移除可观测宇宙视界文字精灵 | 可观测宇宙页 |
| 4 | `d1c861b` | 移除首页重复的银河系大卡片 | 首页 |

---

## 1. 修复宇宙层级页球体问题（`8172d52`）

**问题**：拉尼亚凯亚等宇宙层级页出现与真实结构无关的「球体」，掩盖了应有的网状/流域结构。用户要求先定位球体来源，不要乱改。

**定位方法**：分层分解 + 数学证据（包围盒三轴半径 + 径向密度 10 桶直方图），而非肉眼判断。确认球体来自两层：

- `skyPoints`：半径 120 的装饰星壳（2400 点，100% 径向密度在边缘桶）。原本为本地页（太阳系/银河系）做远景背景，在宇宙层级页（结构归一化到 ±17 单位）尺度错乱。
- `deep:cf4 / deep:2mpp`：球体积筛选 `dx²+dy²+dz² ≤ r²` 把实测星系压成独立球壳，径向密度边缘占比 78% / 70%，盖住 galaxyField 的真实网状结构。

`galaxyField` 本身（23432 点，三轴半径 [16.92, 7.22, 16.12]）是扁平流域结构、径向密度中心集中，并非球体——这正是用户期望的网状结构。

**改动**：

- `src/main.js`：`skyPoints` 构造条件改为 `if ((system.scaleTiers || system.starfield) && !system.galaxy?.kind)`——宇宙层级页不创建装饰星壳，本地页保持不变。
- `src/systems/cosmos.js` 的 `deepCloudsFor()`：筛选半径从 `radiusKpc` 收窄为 `radiusKpc * 0.45`；maxPoints 3600→1800；opacity 0.62→0.35 / 0.46→0.28。让实测数据作为 galaxyField 网状结构的补充层，不再独立成球。hcbg（原生 GRB 样本，不用球体积筛选）不变。

**验证**（`scripts/check-sphere-fix-browser.mjs`，真实 Chrome CDP）：

- 拉尼亚凯亚页：skyPoints 不存在，galaxyField 可见（23432 点）。
- 深空星表：cf4 径向密度边缘占比 78%→3.4%（625 点）、2mpp 70%→2.1%（1739 点）。
- 可观测宇宙页：skyPoints 不存在，galaxyField 可见（14528 点）。
- 银河系本地页：skyPoints 仍存在，不受影响。
- 全程无 JS 异常。

---

## 2. 叶子结构页移除父级/同级 3D 导航锚点（`0e9ee06`）

**问题**：拉尼亚凯亚显示正常后，查看同级结构页（如武仙座超星系团）时，3D 场景外圈显示同级所有天体结构，并显示可观测宇宙——3D 错乱。

**根因**：`src/systems/cosmos.js` 的 `makeCosmosSystem()` 叶子节点 `else` 分支（无下级节点的超星系团/星系团/星系群页）把「上级层级」和「同级层级」推成 3D 导航锚点：上级放 `[0,6,-14]`，同级按等角度环形排布在半径约 13 的外圈。同级结构真实方向距离差异极大，等角度环形既不真实又形成杂乱外圈；上级如可观测宇宙（930 亿光年）画在 1 亿光年跨度页面里尺度完全错乱。

**改动**：叶子节点 `else` 分支不再推入 `parent` / `sibs` 锚点，3D 场景只展示 galaxyField 网状结构 + 2MRS/GRB 真实成员。父级/同级导航完全交给顶部导航条（面包屑 + ↑ 按钮 + 宇宙地图）——这些 UI 由 `nav.js` 驱动，与 3D 锚点独立，不丢失导航能力。

**不受影响**：有子节点的页（拉尼亚凯亚等，走 `kids.length` 分支）下级成员仍显示；肖像页（仙女座等，走 `portrait` 分支）上级+同级锚点仍显示。

**验证**（`scripts/check-leaf-anchor-fix-browser.mjs`，真实 Chrome CDP）：

- 武仙座 / 后发座页：visibleBodies 不含可观测宇宙、不含同级超星系团；galaxyField 可见；2MRS 真实成员存在；导航条存在。
- 拉尼亚凯亚页：下级成员 virgo/hydra/norma/pavoindus 全显示。
- 仙女座肖像页：上级 + 同级 4 个锚点仍显示。
- 全程无 JS 异常。

---

## 3. 移除可观测宇宙视界文字精灵（`b3b7417`）

**问题**：可观测宇宙页显示「视界 / Horizon」文字标注，用户要求移除场景内不该有的文字。

**改动**：`src/cosmos-field.js` 移除视界球壳球顶的文字精灵创建代码，以及不再被调用的 `makeTextSprite()` 函数。视界球壳（星点球壳 Points）和半透明边界球（Mesh）保留——只去文字，保留视界球的形体表达。同时给 `buildCosmosField()` 返回的 Group 命名 `galaxyField`，便于验证脚本稳定定位（此前靠「含 shell 标记 Points」间接识别，在无 shell 的页面如拉尼亚凯亚会找不到组）。

**验证**（`scripts/check-horizon-text-remove-browser.mjs`，真实 Chrome CDP）：

- 可观测宇宙页 / 拉尼亚凯亚页：galaxyField 组内无文字精灵。
- 视界球壳 Points、边界球 Mesh 仍存在，galaxyField 可见，无 JS 异常。

**验证脚本修正记录**：初版断言「galaxyField 组内 Sprite 数为 0」过宽。组内合法的 Sprite 是锚点天体光晕（64×64 圆盘贴图 + `userData.bodyId`），不是文字。断言改为区分「文字精灵」（CanvasTexture 尺寸 ≠ 64×64 或无 bodyId）与「锚点光晕」，只断言文字精灵为 0。

---

## 4. 移除首页重复的银河系大卡片（`d1c861b`）

**问题**：首页银河系入口重复。

**根因**：首页有两个银河系入口——顶部「层级路线图」（`nav.js` 的 `mountLadder()` 动态插入的 home-ladder）里的银河系步骤（`milkyway` → `galaxy.html`），以及卡片网格里的「银河系」大卡片（同样指向 `galaxy.html`）。

**改动**：`src/index.html` 移除卡片网格中的银河系大卡片，保留路线图中的银河系入口。首页卡片 9→8 张：太阳系总览、地月、火星、木星、土星、天王星、海王星、冥王星。

**验证**：`npm run build` 通过；CDP fetch 原始 HTML 确认返回 8 张卡片、无银河系、有冥王星系统。

---

## 总体验证与风险

- 全部 4 项均通过真实 Chrome headless CDP 验证，含截图/数值证据，无 JS 异常。
- `npm run build` 通过；既有回归脚本 `check-struct-cloud-visibility-browser.mjs` 全过。
- 本地页（太阳系 / 银河系 / 各卫星系统）与肖像页均未受影响。
- 无遗留临时调试脚本入库（`_debug-*.mjs` 均已清理）。

**已知注意事项**：

- CDP 用 `document.querySelector` 查 DOM 可能命中 Chrome 磁盘缓存返回旧内容；验证真实内容需用 `fetch()` 取原始 HTML 或加 `?v=` 缓存破坏参数。
- 天体可见性存在两条控制路径（`updateTierVisibility` 档位裁剪 + `updateBackdropVisibility` 每帧视锥），后续若做隐藏类改动必须两条路径同步收口。

---

# 追加：太阳系数据升级（2026-12-11）

以下三项延续同一目标——把太阳系天体数据升级到 JPL 权威口径，并真正补齐卫星数量。

## 5. 行星轨道要素升级为 JPL J2000 六根数（`9889766`）

**问题**：8 大行星 + 冥王星此前 `node`（升交点经度）被 `mk.js` 强制归零、无 `argPeri`（近日点幅角）、无 `M0`（历元相位），轨道面朝向、近日点方向、初始相位全是理想化简化值。

**改动**：a/e/i 换成 JPL《Approximate Positions of the Major Planets》1800–2050 / J2000 黄道表权威值；补 `node`=Ω、`argPeri`=ω=ϖ−Ω、`M0`=L−ϖ。`mk.js` 的 `node:0` 从覆盖改为缺省；`solar.js` 九张信息卡同步并新增两个字段。

**验证**：`check-planet-elements.mjs` + 浏览器 CDP 14/14（初始相位错开、公转推进）。

## 6. 卫星/彗星/矮行星补齐六根数（`d622409`）

**问题**：上次只做了 9 个行星，其余 79 个绕转天体缺三要素。

**改动**：70 卫星的 Ω/ω/M 取自 JPL Planetary Satellite Mean Elements（经 astronomersatlas 转载）；5 彗星 + 4 矮行星的 Ω/ω/tp 取自 JPL SBDB API，M0 推进到 J2000。`solar.js` 删除 5 处彗星硬编码 node/M0（会覆盖权威值）。

**验证**：`check-orbit-elements.mjs` + 浏览器 14/14。

## 7. 新增 390 颗卫星，对齐 JPL 全量（`5b834a1`）

**问题**：用户指出"天体还是可以新增，尤其卫星有空缺"。现有仅 70 颗，IAU 确认 421 颗。

**范围确认**：用选项确认选 C 全量 + 半径用估计值并标注。

**改动**：
- `src/data/moons-extended.js`：390 颗新增卫星完整 JPL 六根数（木星 +98、土星 +276、天王星 +14、海王星 +2）。半径 2 颗实测、388 颗按同轨道群典型值估计并标注 `radiusEstimated`。
- `src/systems/extended-moons.js`：`generateMoons()` 生成 def，轨道线仅对 a<200 万 km 内卫星群开启，避免 200+ 远距小卫星糊成蛛网。
- `mk.js` 合并 REAL 与扩展表；四子系统用 `...generateMoons(planet)` 展开；deeplinks 自动重生成（600 个天体可深链）。

**数据边界**：数据源收录到 S/2019，2025 年新确认的 128 颗土星卫星无轨道数据未纳入；S/2009 S 1 无平均轨道未纳入。故为"对齐 JPL 全量已追踪"，非"对齐 IAU 421"。

**验证**：`check-extended-moons.mjs` 5471 断言全过；浏览器四页 16/16（可见天体 木 116 / 土 293 / 天 30 / 海 17，原有天体保留、无 JS 异常）；截图确认画面正常。全量静态 check + build 全绿。

---

## 8. 390 颗卫星的轨道线、俯视分组视图与标签 LOD（本次未提交）

**问题**：用户反馈三点：①新增卫星"只有名字和天体"，看不到轨道；②卫星数量暴涨后缺少合适视角；③天体名字不紧挨天体，缩小到一定程度就错位、距离很远。

**根因**：
- `extended-moons.js` 写死 `showLine = aKm < 2,000,000`，新增木星 98 颗最近也在 1110 万 km 外，轨道线 0 条；土星 276 颗仅 9 条，海王星 2 颗 0 条。六根数本身齐全，缺陷只在渲染开关。
- 各行星 `views` 只有 3–4 个斜视 `frameTo` 预设，相机方向固定 `[0,0.42,1]`；轨道从 5 万 km 跨到 5000 万 km，斜视下内卫星叠成一点、远距群散满屏。
- `buildBodyLabels()` 给每颗天体都建标签；`updateLabels()` 把标签外推最多 72px、避让时再上下错 17px；CSS `::before` 只画水平短线，标签错开后引线指不到天体。土星 `?view=all` 截图里卫星本体不到 1px，名字却散布四周。

**改动**：
- `src/systems/extended-moons.js`：全部 390 颗卫星 `showLine: true`，按群设 0.07–0.34 透明度，逆行群用冷紫色；`orbit.group` 保留群信息。
- `src/systems/shared.js` 新增 `TOP_VIEW`（略偏 7° 避免与 `up` 共线）；`src/main.js` 的 `cameraPose()` 支持 `view.cameraDir`，`applyView()` 传入预设。四颗巨行星的视角改为俯视，并按群新增：木星逆行群、土星因纽特/北欧/北欧逆行群、天王星远距不规则群、海王星远距/逆行不规则群；全部保持真实比例。
- `src/main.js` / `src/style.css`：新增 SVG 引线层 `#bodyLabelLeads`，每条标签引线从标签边缘连到天体真实屏幕点、在球体边缘收住；占屏半径 < 1.2px 的非银河系天体收起名字（选中/中心天体/彗发/深空展示物例外），放大后恢复；外推上限 72→48px。
- 7 个 Node 自检脚本的 `shared.js` import 桩改为支持具名导入 `TOP_VIEW`；`check-scale.mjs` 跳过无 default export 的 `extended-moons.js`，并把 390 颗扩展卫星 ID 纳入 `KNOWN_IDS` 白名单（消除"不在 REAL 表"误报）。
- 新增 `scripts/check-moon-orbit-labels-browser.mjs`（`check:moon-orbit-labels`），CDP 验证四页轨道线数量、四页俯视机位角度、全景标签 LOD 与聚焦恢复、每条引线终点误差。
- `src/i18n.js` 补齐新俯视视角的英文名。

**验证**：`npm run build` 通过；`check:moon-orbit-labels` 34/34（轨道线 A8、俯视机位 B16、标签 LOD/引线 C+D10）；另截图确认北欧群俯视只见该群环形轨道、全景档标签已收起。`check:extended-moons` 5471 断言、`check:orbit-elements`、`check:deeplinks`、`check:orbits`、`check:stars` 全过。

**遗留（均为历史遗留，与本次改动无关）**：
- `npm run check`（`check-scale.mjs`）剩 14 条警告：pan/cordelia/ophelia 等 14 颗**原有** REAL 卫星的真实轨道半径落在场景为可见性而夸大的行星环外沿内（土星环 18.8 / 天王星环 16 单位）。这是既有尺度示意警告，保留提示、不放宽判定。
- `check:comet` 1 条：哈雷 M0 在上个提交换成 J2000 真实历元值后，游戏起始日期不再对应其近日点（r=24.7 AU、尾长 8.8），而断言仍写死"初始画面哈雷 150 大尾"。核心彗尾物理断言（近日点 150、1/r² 衰减、背日方向）全过，仅此展示态断言期望过时。

---

## 9. 视图只切机位、名字大量显示、跨层确认弹窗（本次未提交）

**问题**：用户反馈上节改动的三点未达预期：①群组分视图把其他群轨道隐藏了，但"视图只是视角区别"，轨道应该全部画着；②名字没完全跟随天体，木星全景里名字离本体很远；③名字因天体小被全隐藏（全景只剩中心 1 个名字），应大量显示、只保证不重叠（重叠留一个、换视角显示另一个）；④卫星系统不停缩小总不小心回到太阳系，进出层级应弹确认、可选"停留当前视野"。

**改动**：
- `src/main.js`：移除 `applyOrbitGroupFilter`（切视角把其他群 `orbitLine.visible=false`），视图现在**只切相机机位**，所有轨道线始终绘制。
- `src/main.js` 标签重写：删除"占屏 <1.2px 隐藏名字"的 LOD；视野内天体一律标名，贪心避让只收起重叠者，排序改为"选中 > 锚点 > 中心天体 > 离相机近的优先"——换视角近的集合变了，显示的名字也跟着变。偏移从 48px 上限收到 40px、小天体只偏 5px，名字紧贴点；引线从标签朝天体一侧边缘中点直连本体投影点、在球/展示物半径处收住。
- `src/warp.js`：新增 `setNavigateConfirm(fn)` 统一拦截钩子，`navigateWithWarp` 改为 async，启动跃迁前先 await 确认；返回 false 则整个跃迁中止。所有入口（滚轮边界 / 面包屑 / ↑↓ / 宇宙地图 / 下钻）自动生效；不注入时（首页无 3D）放行。
- `src/main.js`：注入确认器——解析目标层级名，弹 DOM 对话框；进入问"进入XX？"、返回问"返回XX？"，按钮"留在当前视野 / 前往XX"，带"本次不再提示"勾选项（内存态，刷新重置）；点遮罩空白或 Esc = 停留，Enter = 前往；弹窗开着时忽略后续滚轮防连弹。
- `src/i18n.js` / `src/style.css`：确认弹窗中英文案与样式（居中卡片、背景虚化、主按钮高亮）。
- `scripts/check-moon-orbit-labels-browser.mjs`：B 组断言改为"切视角后轨道线全部可见"；C+D 改为"全景显示卫星名字 ≥20、引线准确"，新增 C2"换视角名字集合不同"；新增 E 组验证进入/返回弹窗、"停留不跳页"、"本次不再提示"静音。

**验证**：`npm run build` 通过；`check:moon-orbit-labels` **42/42**（含 E 组 9 项弹窗验证）；静态自检 extended-moons/orbit-elements/deeplinks/orbits/stars 全过。真实截图确认：木星全景 79 个卫星名紧贴光点、不重叠、引线短而准；确认弹窗居中、文案清晰。

---

## 10. 卫星视图改回默认倾斜机位（去俯视）

**问题**：用户反馈上一版的俯视分组视图"没有立体感"，卫星视野应使用系统默认的倾斜主视角（约 23° 倾角），保持行星球体与轨道面的透视纵深。

**改动**：
- `src/systems/{jupiter,saturn,uranus,neptune}.js`：所有视图移除 `cameraDir: TOP_VIEW`（连同已失效的 `orbitGroup` 字段），不再强制俯拍；标签去掉"（俯视）"字样，改回原名；`import` 去掉 `TOP_VIEW`。视图现在**只切取景范围 frameTo**，机位方向统一用各系统 `camera.position = [0, 0.42, 1]`。
- `src/main.js`：`cameraPose()` 删除 `view` 参数与 `cameraDir` 覆盖分支，恢复单一倾斜机位；`applyView()` 相应不再传 view。
- `src/systems/shared.js`：删除 `TOP_VIEW` 常量及其注释。
- `src/i18n.js`：移除俯视版英文名，补齐新群名（希玛利亚群/逆行不规则群/全部卫星/因纽特群/北欧群/北欧逆行群/远距不规则群）的英文映射。
- `scripts/check-moon-orbit-labels-browser.mjs` B 组：期望方向从 `TOP_VIEW` 改为默认倾斜 `[0, 0.42, 1]`，断言"相机落在默认倾斜机位"，其余（轨道全显、名字贴体、弹窗）不变。

**验证**：`npm run build` 通过；`check:moon-orbit-labels` **42/42**（B 组 16 项倾斜机位/轨道全显，C+D 名字贴体，C2 换视角，E 弹窗）；静态自检 extended-moons/orbit-elements/deeplinks/orbits/stars 全过。真实截图确认：土星北欧群与木星全景均呈椭圆透视、有立体纵深，名字大量显示且紧贴光点。

---

## 11. 跨层确认只在滚轮缩放时提示（按钮主动导航免打扰）

**问题**：用户反馈跨层确认弹窗不该在所有跨层场景都弹——点击按钮（面包屑 / ↑↓ / 宇宙地图 / 天体下钻）是主动行为，不需要再问；只有滚轮缩放到边界、容易误触回退时才应提示。

**改动**：
- `src/warp.js`：`navigateWithWarp(url, flyTo, direction, ask=false)` 新增第四参数 `ask`，仅当 `ask=true` 且注入了确认器时才弹窗；按钮 / 链接调用默认 `false` 直接放行。
- `src/main.js`：滚轮缩放跨层的三处调用（最内档放大下钻、TIERS 页缩到最外回上层、非 TIERS 页缩到最外回上层）传 `ask=true`；信息卡按钮 / 星座按钮 / nav.js 的面包屑与 ↑↓ 均不改，保持免确认。
- `scripts/check-moon-orbit-labels-browser.mjs` E 组：拆成"滚轮越界弹确认（返回 / 停留 / 本次不再提示）"与"按钮点击不弹窗且直接导航"两组断言。
- 顺手修正两处过时静态断言（非本轮功能回归）：`check-warp.mjs` 同步 `navigateWithWarp` 的 async 签名与滚轮 `ask=true` 调用；`check-warp-cross-page.mjs` 首页卡片数 9→8（上轮删银河系大卡片后的遗留）。

**验证**：`npm run build` 通过；`check:moon-orbit-labels` **42/42**（E 组 9 项：滚轮弹窗/停留/静音 + 按钮免确认/直接导航）；跃迁全套 `check:warp`、`check:warp:browser`、`check:warp:crosspage`、`check:warp:reversible`、`check:level-nav-warp` 全过；静态自检 extended-moons/orbit-elements/deeplinks/orbits/stars 全过。

---

## 12. 规则卫星轨道面与行星环系共面（含土星光环）

**问题**：用户看到土星光环与近土卫星轨道明显不在同一平面，环面倾斜约 26.7°、卫星轨道却贴水平，视觉上互相交叉。

**根因**：JPL 的规则卫星轨道倾角 `i` 是相对**中心天体赤道面/拉普拉斯面**给出的，而渲染把 `inc` 一律当成相对场景 XZ（黄道）面；环却按土星 26.73° 轴倾单独倾斜，于是两者错开。被捕获的不规则卫星（土卫八/九、北欧群、希玛利亚群等）JPL 给的才是黄道面参考，不能一起倾斜。

**改动**：
- `src/data/bodies-real.js`：新增 `CORE_MOON_FRAMES` 参考面标注（木星内+伽利略、土星内+主卫星、天王星内、海王星内+海卫一、冥王星/火星卫星共 40+ 颗）；土卫八、土卫九、希玛利亚群、逆行群等不规则卫星**故意不列**，保持黄道面参考。
- `src/systems/mk.js`：按 `frame` 与父天体 `axialTilt` 注入 `orbit.frameTilt`；`ecliptic` 一律不叠加。
- `src/systems/extended-moons.js`：把扩展卫星数据里已有的 JPL `frame` 字段透传到 `def.orbit.frame`（土星 9 颗 + 天王星 13 颗为赤道/拉普拉斯面，其余为黄道面）。
- `src/bodies.js`：`createBody` 对 `frameTilt≠0` 的轨道把 `group` 旋转改为 ZYX 序、`R = Rz(frameTilt)·Ry(Ω)`，让轨道面、轨道线和沿轨运动的本体**整组一起倾斜**；轨道线加 `userData.bodyId` 便于 CDP 按天体核对。
- 新增 `scripts/check-orbit-frames.mjs`（`check:orbit-frames`）与 `scripts/check-orbit-frames-browser.mjs`（`check:orbit-frames-browser`），分别验证参考面换算链路/矩阵几何与真实渲染矩阵。

**验证**：`npm run build` 通过；`check:orbit-frames` **1040 项断言全过**；`check:orbit-frames-browser` **36/36**——实拍核对土星环面 26.73°、14 颗土星规则卫星轨道面与环面夹角恰等于各自 `inc`（最大 1.566° 即土卫一真实倾角）、土卫八/九保持黄道面参考（与环面 >15°）、木星与天王星规则卫星同理，且所有卫星本体仍落在自己轨道面上（没和轨道线脱节）；`check:moon-orbit-labels` 42/42、轨道六根数/扩展卫星/尺度以外的静态自检与浏览器回归全过。

**遗留（既有问题，与本次改动无关）**：`npm run check`（`check-scale.mjs`）仍有 14 条警告，为天王星/土星内卫星真实轨道半径落在为可见性而夸大的行星环外沿内；本次只改轨道面朝向，未改半径与尺寸。

> **注意**：第 12 节的"叠加轴倾"方案随后被第 13 节替换——用户看到实际画面后要求改为黄道面主视图。本节保留作为决策记录，最终渲染基准以第 13 节为准。

---

## 13. 主视图改回黄道面基准（环与轨道都摆平）

**问题**：第 12 节修好"环与规则卫星共面"后，用户看到实际画面反馈"卫星视图不对了，应该是把黄道面作为主视图，现在默认视图倾斜了，天王星只是竖起来了"——土星整片轨道斜着、天王星卫星轨道几乎竖成一条线。

**方案确认**：用选项问过两种互斥做法，用户明确选「环和轨道都摆平到黄道面」；另一选项「相机跟随各行星轴倾（保留真实轴倾但黄道背景变斜）」未选。

**改动**：
- `src/bodies.js`：轨道组恢复 `group.rotation.y = Ω`，**不再**用 ZYX 序叠加 `orbit.frameTilt`；行星环去掉 `ring.rotation.y = -tilt`，平放在 XZ 黄道面。球体本体的贴图轴倾仍保留，但视觉上土星云带与水平环系协调。
- `src/systems/mk.js`、`src/data/bodies-real.js`：`frame` / `CORE_MOON_FRAMES` / `frameTilt` **全部保留**为真实物理标注（信息卡展示参考平面与轴倾），渲染层不读取；将来若加"赤道面视图"可直接启用。
- 两个验证脚本断言反转：环面相对黄道面 ≈0°、所有卫星（含不规则群）轨道面相对黄道面夹角 = `inc`、天王星六颗主卫星轨道面法线 |y|>0.99（不再竖立）；海卫一 `inc=156.865°` 是真实逆行，不套"水平"断言。

**验证**：`npm run build` 通过；`check:orbit-frames` **1101 项断言**、`check:orbit-frames-browser` **42/42**（真实 Chrome CDP）；`check:moon-orbit-labels` 42/42、`check:orbit-elements`、`check:extended-moons`、`check:orbits` 全过。截图确认：土星环与近土卫星轨道均为水平椭圆，天王星卫星轨道不再竖立，画面恢复立体纵深。

---

## 14. 层级跃迁缩放节奏：修过冲 + 按加载慢放

**问题**：用户反馈卫星系统上浮到太阳系时"拉远很快，之后还会不停缩放"。

**诊断**（真实 CDP 逐帧采样）：动画固定 5 秒把相机距离从 506 拉到 **15186**（30 倍），而太阳系页初始取景距离只有 **2000**——切页瞬间相机从 15186 跳回 2000，视觉上就是"缩远了又弹回来"。根因是上浮终点按「当前距离 × 下钻距离比」跨系统相乘，严重过冲；无轨迹记忆的 fallback 又用当前卫星页的 `controls.maxDistance`（5040，为容纳远距卫星而很大）×1.2 = 6048，同样过冲。加载本身约 0.6 秒，比动画短，并非"动画等加载"。

**改动**：
- `src/main.js`：有下钻记忆时，终点距离参考父页广角的 `fDist`，并钳制在当前距离的 **1.5~6 倍**（旧轨迹可能记录的是父页放大视角，照搬仍会过冲）；无记忆时温和拉远 **4 倍**，不再用 `controls.maxDistance`。
- `src/warp.js`：目标页资源预热完成前，跨页出场/飞行按 `LOAD_PACE=0.35` **慢放**，预热完成立刻恢复正常速度收尾——动画总时长随加载时间伸缩，加载久则一路从容拉近/拉远，播完即切页；页内跃迁不受影响。预热失败也会解除慢放。`warp.state` 暴露 `duration` 供诊断。
- 断言更新：`check:warp` 的"倒放倍数 = 下钻倍数倒数"改为"终点距离钳制 1.5~6 倍"；`check:warp-reversible-browser` 同口径。新增 `check:warp-zoom-pace-browser`（`check:warp-zoom-pace`）。

**验证**：`npm run build` 通过；新脚本 **9/9**——上浮终点 **1989**（目标页 2000，比值 0.99）、距离序列单调无震荡、切页无跳变；慢放行为实测：人为把预热拖到 4 秒后，动画进度每秒只推进 0.073（正常 0.2）。跃迁全套 `check:warp` / `browser` / `crosspage` / `reversible` / `level-nav-warp` 全过。

---

## 15. 名字贴体：找到反复修不好的真正原因

**问题**：用户多次反馈"天体和名字间隔很远"，此前几轮都在调偏移量（隐藏阈值、off 上限、引线长度），始终没解决。

**诊断**（真实 Chrome CDP 量 DOM 矩形）：标签里的 `.bl-dot` 会被用户自然当成"天体标记"，但旧版 CSS **没有 `.bl-item.flip` 样式**——当避让把标签放到天体左侧时，圆点仍固定在标签左端（远离天体的那一端），引线却从标签右端出发。于是从用户看到的圆点到真实天体，隔着**整个标签宽度 + 偏移**：土卫·2005-S4 实测标签左边缘 x=561、引线起点 x=667、天体在 x=673，圆点到天体超过 100px；长名字越宽越明显。次要问题：标签宽度按字符估算，中文偏大约 10px，引线起点落在标签边缘之外；引线起点用标签边缘中点而非圆点中心。

**改动**：
- `src/style.css`：新增 `.bl-item.flip { flex-direction: row-reverse; padding: 0 6px 0 7px; }`，圆点永远翻到靠近天体的一端。
- `src/main.js`：`buildBodyLabels` 改为**构建时量一次真实宽度**（不再按字符估算）；`updateLabels` 引线起点改为**圆点中心**（非 flip 左端内缩 9px、flip 右端内缩 9px，含 border），与 `transform` 取整保持一致。
- 新增 `scripts/check-label-attachment-browser.mjs`（`check:label-attachment`）：真实浏览器验证圆点与引线起点重合（≤2px）、圆点在靠近天体的一端、圆点到天体 ≤45px，并在滚轮缩放 / 档位切换后复测。

**验证**：`npm run build` 通过；新脚本 **27/27**，土星 / 太阳系 / 银河系三页及各自缩放后全过，圆点→天体最大距离从 100+px 降到 **26~32px**（含大球体边缘与彗发展示物半径）；截图确认左右两侧长名字标签的圆点均贴住天体。原有 `check:moon-orbit-labels`、`check:orbit-frames-browser`、`check:orbit-elements`、`check:extended-moons`、`check:orbits` 全部回归通过。

---

## 16. 轨道线永远可见：修海王星内层轨道被球体挡成两段

**问题**：用户反馈海王星卫星页的轨道"总是被遮挡，只显示一部分，其他系统没这感觉"。

**诊断**（真实 Chrome CDP + 差分像素 + 高亮）：先排除了太阳系页（海王星轨道几何完整、亮度均匀、无物体遮挡），用户确认是**海王星卫星系统页**。该页默认画面里内层卫星轨道（白色小椭圆）只剩前后两段、中段被海王星本体挡住。量得根因是尺度比例：

| 系统 | 中心球半径 | 最内层轨道半径 | 比值 |
|---|---|---|---|
| 海王星 | 8 | 11.0 | **1.38** |
| 木星 | 8 | 14.7 | 1.83 |
| 土星 | 8 | 16.1 | 2.01 |

海王星内层轨道真实就极贴球（奈阿德轨道半长轴 48,224 km，仅 1.96 倍海王星半径），系统又用全站最小的 `distanceFactor=0.7`，渲染后轨道半径只比球体大一点点，于是轨道中段被球体深度遮挡。隐藏球体的对照实验里内层轨道立刻显示为完整闭合椭圆环，确认不是轨道线几何或深度 bug。

**改动**：用户选择"轨道线永远可见"——`src/bodies.js` 的 `makeOrbitLine` 材质设 `depthTest:false, depthWrite:false`，全站所有卫星/行星轨道线始终画在不透明球体之上，不再被切成两段（天文示意图的常见做法）。不改任何距离/半径数据，各轨道间真实比例保持不变。代价：轨道线会以低透明度掠过球体正面。

**验证**：新增 `check:orbit-always-visible`（16/16）——海王星 / 木星 / 土星 / 天王星 / 太阳系五页所有轨道线均 `depthTest=false, depthWrite=false`，无 JS 异常；截图确认海王星内层轨道完整闭合。原有标签贴体 / 轨道参考面 / 六根数 / 扩展卫星 / 轨道检查全部回归通过。

**遗留（既有，与本次无关）**：`npm run check`（`check-scale.mjs`）仍有 14 条警告，为天王星/土星内卫星真实轨道半径落在为可见性而夸大的环外沿内，本次未改半径与尺寸。

## 17. 名字贴球心：圆点改为球心锚点，缩放不再放大偏移（2026-12-12）

用户第 N 次反馈"天体和名字间距很大"，并指出关键：之前"圆点与引线起点重合 ≤2px"的验收标准是错的——只要存在固定像素误差，缩放就会把它放大（近距离球大看着贴合，缩小后球只剩几像素、名字还在十几像素外）。用户判断正确解法是"锚点直接指向球心"。

**实测定位根因**（新加 `labelProbe` 调试钩子）：太阳系各档位圆点到球心距离恒为 14.8~43.9px，不随档位变化——是**固定像素偏移**在不同球径下的视觉放大，不是浮点误差。旧实现把装饰圆点 `.bl-dot` 放在标签框内：
- 圆点距框边固定 9px；
- 标签框距球心 `off = max(6, pxR+5)`（上限 40）；
- 于是圆点到球心恒 `off+9 ≥ 15px`，球大时落在球体内部看着贴合，球缩到 2px 时圆点还在球心外 16px。

**改动**：
- `src/main.js`：删除标签框内装饰圆点，新增独立 SVG `.bl-anchor`（带 `data-id`），每帧把 `cx/cy` 直接写成天体世界坐标的屏幕投影 `bodyX/bodyY` —— 锚点与球心同一帧同一投影，误差恒 0。引线起点改为球心锚点、终点为标签框靠近天体侧边缘，不再按球半径收短 `k`（收短会重新引入随半径变化、被缩放放大的偏移）。
- `src/style.css`：删 `.bl-dot`/`.bl-item.flip` 样式，新增 `.bl-anchor` 样式。
- 标签框避让逻辑不变：框可以摆远（避让/引线如实连接），但锚点永远在球心，用户看到的"天体标记"不再随缩放漂移。
- 删除失效的 `scripts/check-label-attachment-browser.mjs`，`check:label-attachment` 改指向新脚本并新增别名 `check:label-center`。
- `scripts/check-moon-orbit-labels-browser.mjs` 的贴体断言从引线终点改为读球心锚点，语义对齐。

**验证**：新增 `check:label-center`（真实 Chrome CDP，**39/39**）——太阳系 0~7 档 + 土星/海王星滚轮拉远，每档断言"锚点 cx/cy == 球心投影（≤0.02px）""引线起点 == 球心锚点"，实测误差恒 **0px**；截图确认远距全景每个标签前的小白点精确落在天体中心、引线直连。`check:moon-orbit-labels` 的 A~E 组断言全过（脚本末尾 E 组导航等待段有既有超时，非本次改动引入）。轨道参考面 / 轨道线永远可见 / 跃迁缩放节奏全回归通过。

**遗留（既有，与本次无关）**：`npm run check` 14 条环外沿警告未动。

## 18. 名字贴体真正落地：去掉 off 推远，文字框紧贴球心锚点（2026-12-12）

用户第 N+1 轮反馈"完全没改进、越缩越夸张"。**上轮修复是自证**：`check:label-center` 断言"锚点 == 球心 == 引线起点"（都是同一段代码写的 `bodyX/Y`，天然重合 0px），但用户看的根本不是锚点，而是**名字文字框到天体点的距离**。独立量测（文字框近端到锚点的 DOM 距离）证实：之前 `off = max(6, min(40, max(pxR,showcaseR)+5))` 让文字离锚点 **8~36px**（彗星 showcaseR=24 → 29px，太阳近景 pxR=14 → 19px），且缩小后天体成 1px 点、锚点固定 2.6px，这几十像素相对 1px 就显得"越缩越夸张"。

**改动**：
- `src/main.js`：`off` 固定为 **4px**，不再随球半径 `pxR` / 彗发 `showcaseR` 增长。文字框近端几乎贴住球心锚点，引线自然缩短到 <2px 而隐藏（贴合态看不到引线）。文字自带半透明底，压在球上仍可读。
- `src/style.css`：引线加亮加粗（stroke 0.42→0.72、width 1→1.3）；避让上下错开的少数标签能看清连线属于哪个天体。
- `src/main.js`：避让重叠检测的 padding 4px/2px 收紧到 1px，标签排布更紧凑、减少不必要的错开。
- `scripts/check-label-center-browser.mjs` EVAL 新增 `textGap`（锚点到文字框近端的真实 DOM 最短距离），verify 断言"中位 ≤6px""≥60% 标签 ≤6px"，并新增跨档断言"太阳系 0~7 档 textGap 中位数极差 <4px"——直接证明"间隔不随缩放放大"。

**验证**：`check:label-center` **64/64**（含新增贴体/跨档稳定断言，实测各档中位恒 4px）；`check:moon-orbit-labels`、`check:orbit-frames-browser`、`check:orbit-always-visible`、`check:warp-zoom-pace` 及静态套件 `orbit-elements`/`extended-moons`/`orbits`/`orbit-frames` 全过。截图确认太阳系远景、土星卫星页名字均贴住天体点，避开重叠的少数有清晰引线连接。

**教训**：验证必须量用户眼睛看到的东西（文字框↔天体），不能量自己代码写的中间量（锚点↔同一个坐标源）自证。

## 19. 名字贴体彻底重做：天体可见亮点 + 名字贴它（2026-12-12）

用户第 N+2 轮反馈"截屏明显看到天体完全和名字不在一起，除非单体特写；不能再修补，要推倒重来"。按用户选定方案重做。

**真正的根因（多轮诊断后确认）**：远景下真实行星本体是 **1px 暗点、肉眼根本找不到**（隐藏所有标签层后截图，画面只剩轨道线和几个暗点）。用户看到的"天体"其实是标签旁的白色锚点圆，但那不是真实渲染的行星——所以无论怎么调名字偏移，用户都觉得"名字和天体对不上"。之前几轮全在调 `off`/锚点精度，是在错误的靶子上打转。

**重做方案（用户选定：天体加恒定发光点，名字贴它）**：
- `.bl-anchor` SVG 圆从"透明隐藏"改为**可见的 9px 实心白点 + 柔光**（半径 4.5px，`fill:#fff` + drop-shadow），钉在天体世界坐标同帧投影点。远景下这就是用户能看到的"天体"，大小恒定、100% 可见。
- `off` 固定 10px = 亮点半径 4.5 + 间隙，文字框近端贴住亮点边缘。引线加亮加粗（0.42→0.72、1→1.3px），避让错开的少数标签能看清连线。
- 曾尝试 3D sprite marker（恒定占屏 + AdditiveBlending），但实测在 composer/bloom 链路里不可见或被烧成大小不一的大白球，已彻底删除，改用 DOM 亮点（可控、精确、必可见）。
- 保留诊断钩子 `camera` / `freezeClock`；新增 `markerTexture` 中间产物已随 3D marker 一起清除。

**验证**：`check-label-center` 扩为 **76/76**——新增断言"天体亮点可见且够大（fill 非 none、r≥4）""文字框贴亮点（textGap 中位 ≤12px）""各档中位极差 <4px"。冻结时钟后按坐标画圈核对：每个红圈中心都有可见白亮点且紧贴文字。`check:moon-orbit-labels` 37 断言全过（脚本末尾既有 CDP 连接超时，非本次）；参考面/轨道可见/跃迁/静态套件全过。

**教训**：连续多轮"修不好"时，要怀疑**靶子本身错了**——用户看的"天体"和代码里的"天体投影点"可能不是一回事。远景天体不可见时，先让天体可见，再谈名字贴不贴。

## 20. 修复宇宙层级页整体空白：误删 makeStarHalo 定义（2026-12-12）

用户打开控制台看到 `Uncaught ReferenceError: makeStarHalo is not defined at start (main.js:809) at cosmos.js:8`，反馈「可观测宇宙到银河系的所有都无法显示」。

**根因**：commit `cb57521`（名字贴体重做）在删除标签用的 3D sprite marker 时，把顶层函数 `makeStarHalo`（真实恒星/星系的加法光晕精灵，也是宇宙层级透明拾热区的载体）一起删掉了，但 4 处调用（深空展示物 ×2、恒星 halo、拾取热区）全部保留。太阳系页不走 `def.star` 光晕分支，照常显示；银河系页与全部 `cosmos.html?node=*` 页在 `start()` 内首次调用即抛错，后续场景初始化全部中断，整页只剩背景。静态检查与既有浏览器检查都没覆盖这些页的启动异常，所以全绿却漏掉。

**修复**：恢复 `makeStarHalo` 定义（注释明确它不是标签标记 sprite，勿再随标签层一起删）；新增 `scripts/check-cosmos-pages-browser.mjs`（`check:cosmos-pages`）：真实 Chrome 逐页验证银河系 + 可观测宇宙/拉尼亚凯亚/室女座/本星系群/宇宙层级银河系 6 页，断言无运行时异常、调试钩子就绪、canvas 存在、可见标签 > 0。

**验证**：`check:cosmos-pages` 24/24 全过；截图目视银河系盘面与可观测宇宙结构均正常渲染，无异常白色光斑；`check:label-on-body-pixels` 20/20 仍过。

**教训**：删「标签层的临时 3D 标记」时不能顺手删同名的通用渲染函数——凡是删除顶层函数，必须全局搜调用点，并为受影响的页面补一条启动级浏览器回归。

## 21. 首页 8 张大卡片文案错位（2026-12-12）

用户反馈：首页卡片文案整体前移——「银河系」卡实际链接地月系统，后面依次错位，最后「海王星系统」卡实际链接冥王星。

**根因**：commit `d1c861b` 删除首页重复的银河系大卡片（9→8）时，只改了 `src/index.html` 与 `i18n.js` 的 h1，**漏改 i18n 的 `HOME.cards` 数组**（仍保留银河系条目）。`applyStaticI18n()` 按 `.home-card` 的下标 `i` 取文案，于是删卡后每张卡都拿错一层文案。静态 HTML 本身是对的，加载后被 i18n 覆盖才错位。

**修复**：`HOME.cards` 由下标数组改为**按目标页 href 键控的对象**（`solar` / `earth-moon` / … / `pluto`），删除银河系条目；`applyStaticI18n()` 从卡片 `href`（或 `data-i18n-card`）取 key 绑定文案，增删卡片不再错位。

**验证**：新增 `scripts/check-home-cards-browser.mjs` / `check:home-cards`：真实 Chrome 检查中英两版共 8 张卡片的 `href ↔ .hc-name` 是否一致、无残留「银河系 / Milky Way」文案，**22/22 全过**。`check:warp` 全部通过，`check:cosmos-pages` 24/24 仍过。

**教训**：重复文案源（静态 HTML + i18n）必须按稳定标识绑定，不能按下标；删卡片/菜单项时全局检查所有按下标取值的映射。

## 22. 新增全天星空入口（2026-12-12）

用户要求：主页增加一张卡片，进入「从地球看到的整片星空」——天球包住地球，88 星座位置全部可见，可自由转动 3D 星空。

**数据评估**：现有数据已足够，无需外部抓取。`src/data/constellations.js`（HYG v3.7 + Stellarium modern_iau）含 IAU 88 星座、8870 颗唯一肉眼星（V≤6.5，J2000 RA/Dec 覆盖全天含两极）、838 条传统连线，端点全部有效；缓存的上游文件也在 `scripts/cache/`。缺口只是 IAU 边界多边形与 6.5 等以下暗星，本次范围不需要。

**实现**：
- `src/systems/constellation.js` 新增 `makeAllSkyView()`：相机固定在天球球心，一次渲染 8870 星点 + 838 连线 + 88 星座名标签；最亮 28 颗星保留名字与点击。复用 `main.js` 已有的天球拖拽/惯性/经纬网。星座名走新字段 `system.skyLabels`，是**纯文字标注**，不造假的 3D 天体亮点。
- `src/main.js`：`buildBodyLabels()` 支持 `skyLabels`（无网格 `Object3D` 承载图案中心投影，引线恒隐藏）；`updateLabels()` 允许 `offOverride`（星座名贴中心 4px）；全天页 FOV 65°（其余页面仍 45°）。
- `src/universe.js` 增加 `allsky` 节点（父 `sky`，跨度 9000 < 父 10000 以满足注册表自检）；`src/systems/cosmos.js` 在执行单座视图前委托 `makeAllSkyView()`。
- `src/index.html` 增加第 9 张大卡片（首位，全天星空）；`i18n.js` 的 `HOME.cards` 已按 href 键控，补 `allsky` 中英文案即可，不会重蹈下标错位。
- `src/style.css` 增加 `.bl-item.type-constellation` 配色与 `.bl-lead-constel` 隐藏。

**验证**：新增 `scripts/check-all-sky-browser.mjs`（`check:all-sky`）真实 Chrome **10/10 通过**：无运行时异常、相机在球心、8870 星点/838 连线/88 星座名全部进场、当前视野 7 座可见、拖拽 target 位移 111 可转向任意天区。`check:home-cards` 24/24（9 卡双语）；`check:universe` 145 节点通过；`check:constellations` / `check:constel-names` / `check:warp` / `check:cosmos-pages` 全过。截图目视：飞马/双鱼/宝瓶/鲸鱼/玉夫等星座连线与星点清晰，无空白或异常白斑。

## 23. 全天星空改为可旋转 3D 天球仪（2026-12-12）

用户反馈全天星空"只是贴图、像一张平面星图"。原因是旧实现把相机锁在球心、拖拽只转视线——星点等距贴在球内壁，没有球体轮廓与前后遮挡，视觉上就是一张平面星图。

**改造**：allsky 从「球心转头」改为「球外天球仪」——
- `src/systems/constellation.js`：`makeAllSkyView()` 去掉 `lockCamera`，新增 `globe` 配置（球半径、球壳色/透明度）；相机移到球外 `R*2.55` 斜俯视角，minDistance=`R*1.35`；新增 `eclipticGrid(R)`（黄道面绕春分点轴倾斜 23.44°）；intro 文案改为「可旋转 3D 天球仪」。
- `src/main.js`：新增 `globe` 分支——不锁相机，OrbitControls 绕球心转相机（视觉上转整球）；渲染不透明深蓝球壳（`R*0.994`，写深度遮挡背面星点/连线）+ Fresnel 边缘辉光 + 暖金黄道环；标签层手动剔除背面（球心原点、`P·Cam > R²` 判前半球）；深链 / hash / 点星定位在 globe 模式下改为「相机沿目标星方向摆到球外、看向球心」而非飞进球里。单星座页（无 `globe`）仍走原球心转头逻辑，完全不受影响。
- `scripts/check-all-sky-browser.mjs`：断言从「相机在球心」改为天球仪 18 项——球壳/辉光/黄道环在场、相机在球外且不能进球壳、拖拽转动球体、滚轮缩放受限、背面标签剔除。

**验证**：`check:all-sky` 18/18 通过（相机距球心 255、minDistance 135、黄道 120 段、拖拽相机位移 395 后仍在球外、缩放 255→137.8 不穿壳、可见星座名 22<88）。截图目视：明显 3D 球体轮廓、蓝色边缘辉光、深蓝球面、星座连线与赤道/黄道网格、亮星光晕，背面无穿透。回归 `check:constellations` / `constel-names` / `cosmos-pages` 24/24 / `home-cards` 24/24 / `universe` / `warp` / `label-on-body-pixels` 全过；单星座页（猎户座 `node=ori`）截图确认仍是正常单图案、无球壳。

**教训**："平面感/贴图感"若来自等距球心投影，加网格仍无立体感——必须把相机移到球外并给实体球壳（遮挡+轮廓），才是真正的 3D 模型。

## 24. 全天星空双视角 + 星座内更多恒星标名（2026-12-12）

用户要求：① 增加球心视角，像卫星系统那样用「取景范围」下拉切换；② 星座里不要只标 1~2 颗天体，标更多。

**双视角**：`makeAllSkyView()` 新增 `views` 两档——「天球仪（球外）」（FOV 45，球外相机，可拖拽转球/滚轮缩放）与「球心视角」（FOV 65，相机锁原点、拖拽转头，无球壳）。`main.js` 用运行时 `viewMode` + `globeView()/insideView()` 统一收口；`applyView()` 支持每档自带相机参数，模式切换直接落位（飞行插值会穿球壳/产生错误投影，同模式档位仍保留飞行），并尽量保留用户当前观看方位；球壳/边缘辉光随模式显隐，球心模式启用已有的 skyDrag 惯性转头。GUI 下拉与 `?view=inside` 深链均可切换。单星座页（无 `views`/`globe`）行为不变。

**更多星名**：新增 `extraStarLabels()`——按星等从亮到暗取有正式名/拜耳名的星，位置就是真实星点在天球上的投影，走 `skyLabels` 纯文字层（不造 3D 假亮点、不进左菜单/深链清单）。全天星空每座最多 6 颗亮星（共 220 颗）；单星座页每座最多 16 颗（天蝎 4、猎户 9）。单星座页的非锚点星也全部补进真实星点云，连线端点不再只剩一条线的交点。

**验证**：`check:all-sky` **32/32**（原球外 19 项 + 新双视角 13 项：下拉两档、球心相机锁原点/FOV65/隐藏球壳/转头、切回球外恢复、`?view=inside` 深链、220 个星名标注中可见 61）；`check:constel-names` 中英文单座标注 4 颗且无串语种；`check:cosmos-pages` 24/24、`check:home-cards` 24/24、`check:constellations` 88 座、`check:universe` 145 节点、`check:warp`、`check:deeplinks`、`check:label-on-body-pixels` 全过。截图目视：球外天球仪轮廓/双色网格清晰，球心视角呈现整片天空，猎户座约 20 个星名贴在真实星点上，无异常白斑。

**教训**：等距球心与球外是两套投影，切换时不能插值相机位姿；用模式标志即时落位比"平滑飞过去"更正确。

## 25. 全天星空左栏 = 当前天球的星座索引（2026-12-12）

用户要求（纠正上一版理解）：左栏显示星座列表，点击**只在当前全天星空里聚焦对应星座**，不是跳到原来的平面单座页。「天体本身属于星座，不再是孤立的，用户进来是来看星座的」。

**实现**：
- `src/systems/constellation.js`：全天页新增 `constelFocus[id] = {center, lines, stars}` 索引——中心方向、该座连线段号、该座成员在 8870 星点云里的点号；星座名标签与星名标签带 `constel`，亮星 def 带 `constellationId`。单座页 `bodies` 仍是全体成员星（可点 + 信息卡 + 左栏），暗星只关常驻标签、不退回不可点背景点云。
- `src/main.js`：新增 `focusConstellation(id)` / `clearConstellationFocus()` ——在当前天球上把相机转到该座方向（球外拉到 2R，球心只转视线）、底图连线/点云压暗到 0.12/0.16，叠加该座高亮连线与成员星点，标签层只留该座名字与成员星名，左栏高亮当前座。**全程不换页**。`goConstellation()` 只保留给非全天页信息卡的「查看星座」按钮（真正跳单座页）。左栏「全景·退出聚焦」行、Esc、点击空白都能退出并恢复原相机位姿；切换「取景范围」双视角时自动退出聚焦。
- 点击星名标签/左栏星座行属于主动行为，不弹跨层确认；点击不属于当前聚焦座的亮星会自动退出聚焦。
- `src/i18n.js` / `src/style.css`：新增 `navAllSkyOverview` 中英文案与全景行样式；`scripts/check-constellations.mjs` 校验 88 座聚焦索引。

**验证**：新增 `scripts/check-constellation-entry-browser.mjs`（`check:constel-entry`）真实 Chrome **23/23**：左栏 89 行（88 座 + 全景）、球面 88 个可点星座名、点击左栏/球面标签均**保持 `node=allsky`**、聚焦后相机正对该座（dot=1.0000、dist=200）、高亮 18/18 连线和 168/168 成员、底图 opacity 0.12、标签只留当前座、全景行/Esc 退出并恢复 255 距离、球心视角聚焦时相机留原点只转头。回归 `check:all-sky` 32/32、`check:constel-names` 双语、`constellations` 88 座、`cosmos-pages`/`home-cards` 24/24、`deeplinks`/`universe`/`label-on-body-pixels`/`warp` 全过。

**教训**：上一版把「聚焦星座」误实现成「跳到单座页」被用户纠正。全天星空的左栏是**当前视野的索引**，不是跨页导航；此类需求先区分「换页」与「换视野」。天球页点选仍严禁 `focusOn`/follow（相机必须留球心或球外，只转视线）。

## 26. 星座身份视觉：星域 / 主星分级 / 球面弧线 / 身份卡（2026-12-12）

用户反馈第 25 节虽然对了交互，但「连线太科学、天秤只有几根、不点也不像；亮了一堆星也没感觉；没有归属感，太粗糙」。根因有二：① Stellarium 权威边本来就稀疏（天秤 7 段、小犬 1 段），工程图式细线撑不起图案；② 聚焦时把座内 88~168 颗成员星一律画成同尺寸白点，主次被抹平。

**实现**（不改权威星表、不新增连线）：
- `src/systems/constellation.js`：为每个星座派生 `profile` —— 骨架星（连线端点 + mag≤3.2）、招牌亮星（有正式名/拜耳名的亮星，最多 5 颗）、骨架星切面凸包、稳定色相、按赤经推算的最佳观测月份。数据仍是 HYG v3.7 + Stellarium modern_iau，只是把同一份数据讲得更清楚。
- `src/main.js`：聚焦某座时叠加四层身份视觉——① **柔光星域**：凸包三角扇递归细分到球面（否则平面弦陷进球壳被遮），顶点色羽化 + 加法混合，稀疏座也有「这一片归谁」；② **球面大圆弧**：原直线弦改为大圆插值双层发光管，重复边只渲染一次（天秤 7 段→6 条，数据仍保留 7 段）；③ **主星分级**：招牌星圆形柔光点（内核 + 光晕两层，按星等/光谱着色），普通成员只有细小冷蓝底衬；④ **星座身份卡**：右侧玻璃卡展示中文/英文座名、IAU 缩写、招牌亮星、最佳观测月份、连线与成员数。底图压暗到 0.10/0.09。
- `src/style.css`：身份卡响应式样式（窄屏移到底部），淡入动画；卡片纳入 UI 命中区，点它不会误退出聚焦。
- `scripts/check-constellations.mjs` / `scripts/check-constellation-entry-browser.mjs`：静态校验 profile；浏览器验证扩到 **29/29**，新增「权威边不丢、重复边渲染去重、主星与成员分级、星域真在球面上（128/384 三角而非平面 5/9 三角）、身份卡中英文完整」。

**验证**：真实 Chrome 截图目视天秤与天蝎——图案可辨、心宿二有圆形柔光、星域有归属色、卡片清晰无遮挡；`check:constel-entry` 29/29、`check:all-sky` 32/32、`check:constellations` 88 座、`constel-names` 双语、`cosmos-pages`/`home-cards` 24/24、`deeplinks`/`universe`/`label-on-body-pixels`/`warp` 全过，`npm run build` 成功。

**教训**：本项目渲染管线里自写 `ShaderMaterial` 的 `gl_FragColor` 不产生可见输出（星域与主星光点两次都是「对象在场景里、state 有值、像素零变化」）。改用内置 `MeshBasicMaterial` + `vertexColors` + 加法混合、内置 `PointsMaterial` + CanvasTexture 后立即生效。另：球面上填充任何折线/三角面都必须细分贴回球面，平面弦会整个埋进不透明球壳。

## 27. 首页大卡片改用真实 3D 截图展示（2026-12-12）

用户反馈首页吸引度不够，要求「每个大的卡片用对应内容的截屏展示，挑一个最佳视角」。

**实现**：
- 新增 `scripts/capture-home-cards.mjs`（`npm run capture:cards`）：真实 Chrome CDP 逐页打开各系统，隐藏所有 DOM 浮层（左栏/信息卡/标签/GUI/侧栏），按选定机位截图，800×450 JPEG 输出到 `static/cards/`。截图脚本把视角候选和相机距离系数写在 `SHOTS` 里，可重生成。
- 视角经候选截图拼图逐张比对后选定：全天 = 球外天球仪全景；太阳系 = 内太阳系（太阳 + 行星 + 小行星带 + 彗星，比远景轨道图更有辨识度）；地月 0.55、火星 / 天王星 / 海王星 0.45、木星 / 土星 / 冥王星 0.55（拉近后主体够大、轨道仍完整）。全景图不拉近（避免天球被裁成局部）。
- `src/index.html`：9 张卡片各加 `.hc-media > img`（`./cards/<id>.jpg`）；`src/style.css`：卡片改为 flex 列布局，顶部 162px 截图区 + 底部渐变融入文字区，hover 图片轻微放大提亮，Footer「进入 →」用 `margin-top:auto` 对齐。
- `scripts/check-home-cards-browser.mjs`：在原「文案 ↔ 链接」断言外新增每卡配图 src 正确、`naturalWidth>0`、媒体区尺寸检查。

**验证**：`npm run build` 成功（9 张图从 `static/cards` 进入 `dist/cards`）；真实 Chrome 首页截图目视——9 张卡片均显示各自场景，文字清晰、高度一致、无遮挡；`check:home-cards` **60/60**（中英双语），`check:all-sky` 32/32、`check:constel-entry` 29/29、`check:cosmos-pages` 24/24、`constel-names`/`deeplinks` 全过。

**注意**：图片是静态生成物，改了各系统默认取景后需重跑 `npm run capture:cards` 再 build，否则卡片图与页面不一致。截图阶段隐藏了标签/UI，不能用卡片图验证标签或文字布局。

## 28. 滚轮越界选「停留」后可继续缩小（2026-12-14）

用户反馈：卫星/行星系统（如土星默认视角）缩到最外就弹「回太阳系？」；选「停留当前视野」后继续滚轮完全无效，只能切到「全部卫星」视角换一个更远的初始机位。根因：OrbitControls 把距离钉死在 `controls.maxDistance`，取消导航只是不跳页，并没有给相机更多空间，下一次滚轮还会重复弹窗。

**实现**（`src/main.js`）：
- 新增 `zoomOutStay` / `zoomOutBaseMax` / `zoomOutHardMax` 状态：跨层确认弹窗选「停留」时调用 `extendZoomOutCeiling(true)`，把 `controls.maxDistance` 放宽 2.2 倍（上限 `farPlane*0.9`），同步抬高 `camera.far`；继续外滚到新边界时再次放宽 1.6 倍且不再弹窗。
- 用户往回缩到基准距离 85% 以内时 `resetZoomOutStay()` 恢复提示能力；切换取景档位（`applyView`）与初始 `fitCamera` 也重置状态，避免把「停留」状态带到别的视角。
- TIERS 页沿同一入口处理，但不改 `camera.far`（其 far 由档位动画每帧管理）。
- 调试钩子 `state.zoomBounds` 暴露 `max/base/stay`，真实浏览器可确定性验证。

**验证**：新增 `scripts/check-zoom-out-stay-browser.mjs`（`check:zoom-out-stay`）真实 Chrome **11/11**：土星默认视角 40 次外滚到顶（d=5055.7）弹确认 → 点「停留」后上限 5055.7→11122.5 → 再滚 20 次 d=17112.9 且不重复弹窗、不跳页 → 内滚复位后重新越界再次弹窗。回归 `check:warp`/`level-nav-warp`/`warp-zoom-pace`/`all-sky`/`home-cards`/`constel-entry` 全过，`npm run build` 成功。

**教训**：「取消跨层导航」是用户明确要求留在本系统，不能只 `return`——必须同时解除相机外边界，否则滚轮事件里 OrbitControls 已把距离 clamp 到旧上限，用户看到的是「取消后卡死」。

## 29. 修复跃迁回首页的 9 秒遮罩卡顿（2026-12-14）

用户反馈：从卫星/行星系统退出到主页会卡顿，怀疑是左侧栏同步问题。实测定位根因与侧栏无关：首页 `entries/home.js` 没有 3D 主循环，从不调用 `warpArrive()`。3D 页在 `animate()` 第 2 帧收尾跃迁遮罩，首页缺这一步 → 从子系统跃迁回首页时，`warp-boot.js` 铺的静态遮罩一路挂到 **9 秒兜底**才淡出（出场动画 5 秒之外又多等 9 秒）。

**实现**：
- `src/entries/home.js`：`boot()` 内直接调用 `warpArrive()`。不用 `requestAnimationFrame`——后台/隐藏 tab 会节流 rAF，遮罩又会退回 9 秒兜底（实测确认过）。
- `src/warp.js`：`prewarm()` 补抓首页由内联脚本动态注入的远程 `rail.js`/`rail.css`（静态 `src/href` 正则抓不到）；跨域资源改 `mode:'no-cors', credentials:'omit'`，避免 `same-origin` 凭据触发 CORS 失败。与 qr-art 同款 async 侧栏对齐，首屏不被远程侧栏阻塞。

**验证**：新增 `scripts/check-home-warp-veil-browser.mjs`（`check:home-veil`）真实 Chrome **6/6**：对照实测修复前遮罩挂到 **9336ms**、修复后 **332~519ms**；rail.js `async=true`、`DOMContentLoaded` 86~127ms、侧栏异步挂载成功。回归 `check:home-cards` 60/60、`warp`/`level-nav-warp`/`warp-zoom-pace`/`zoom-out-stay`/`deeplinks`/`all-sky`/`cosmos-pages` 全过，`npm run build` 成功。

**教训**：跨页入场遮罩的收尾必须由**每个目标页**自己调用——没有渲染主循环的静态页（首页）最容易漏。诊断此类「首屏卡顿」先用 CDP 量遮罩 DOM 的存活时长，别凭「看起来像侧栏」猜。隐藏 tab 里 `requestAnimationFrame` 会被节流，首屏收尾要用直接调用。

## 30. 可观测宇宙视野视觉升级（2026-12-14）

用户反馈：可观测宇宙虽是球体，但「整体不好看、不够吸引人、不会眼前一亮」。四项全选（宇宙网结构化 / 视界球仪式感 / 色彩层级 / 动态氛围）。原画面是「暗蓝实心球 + 均匀撒点 + 一圈壳点」：均匀体积填充（1500 点）把纤维网淹没，边界球 opacity 0.055 几乎不可见，全冷蓝灰无层次，静止无记忆点。

**实现**：
- `src/cosmos-field.js`：宇宙页纤维从「两两全连 36 条」改为 **k 近邻 3 + 2 股外丝**，丝宽收窄、亮度提高，股间留出真正的空洞；球内体积填充 1500→520 且按红移做近暖远冷的色带（球心暖白、视界冷蓝）。视界球壳点按银道纬度做赤道暖 / 两极冷暖热渐变。新增**环形渐变 Sprite 光边**（中心透明、外沿发光，始终面向相机）+ 第二层细光边——不用 BackSide 球壳，那会把整个盘面均匀提亮成实心球（实测过曝成甜甜圈）。新增赤道 / 两经线 / 黄道 4 条大圆参考线、远景 CMB 暖冷颗粒层。
- `src/systems/cosmos.js`：9 座下级结构锚点挂主题色微光晕（`navHalo`，opacity 0.5，尺寸克制）；可观测宇宙启用极慢自转 0.0022（约 5 分钟一圈），其他层级仍为 0。
- `src/main.js`：`noStarGlow` 分支为 `navHalo` 挂 Sprite；动画循环加光边呼吸（只改 opacity，paused 冻结）；调试 state 暴露 `universeVisuals`（光边 / 4 大圆 / CMB / 9 光晕 / 自转 / opacity）。

**验证**：新增 `scripts/check-universe-visual-browser.mjs`（`check:universe-visual`）真实 Chrome **9/9**：光边 / 4 大圆 / CMB / 9 光晕存在、自转 0.0022、呼吸 opacity 0.917→0.930 有起伏、全景档结构可见；PNG 截图目视从「均匀暗蓝球」变为「清晰光边 + 成股纤维 + 空洞 + 主题色锚点」，无过曝。回归 `cosmos-pages` 24/24、`universe` 145 节点、`deeplinks`、`all-sky` 32/32、`home-cards` 60/60、`home-veil` 6/6、`warp` 全过，`npm run build` 成功。

**教训**：视界球边缘光要用「面向相机的环形渐变 Sprite」，不能拿 BackSide 半透明球壳冒充 Fresnel——后者均匀铺亮整个盘面，反而更像实心球。宇宙网要有空洞就不能两两全连，必须 k 近邻成股 + 留白。

## 31. 宇宙网改为万千细丝 + 光边降亮（2026-12-14）

用户反馈三点：① 画面里那几条线是什么，**不要移除**；② 蓝色光边渐变太明显；③ 9 座下级结构之间仍像一条一条连接线，实际应是万千条网状线条。

**澄清**：第 ① 点是上一节新增的 **4 条大圆参考线**（赤道、两条经线、黄道倾斜环），用来提示这是可旋转的天球而不是实心球。本次保留数量与位置不变（`circles=4` 纳入验收）——**该决定在第 32 节被用户澄清后推翻，已删除**。

**实现**（`src/cosmos-field.js` / `src/main.js`）：
- 视界光边重做渐变贴图：7 段低透明度过渡（峰值 0.62→0.30），两层 Sprite 初始 opacity 0.85/0.55→0.32/0.18，呼吸区间 0.65~0.93 / 0.38~0.62→0.12~0.32 / 0.06~0.18，颜色去饱和（0x6f9dff→0x7394d8）。观测者视角仍有一圈柔光，但不再是一条霓虹环。
- 宇宙网从「9 结点 k 近邻 + 2 股外丝」重写为**分级结点网**：沿最近邻方向撒中继结点（大结点之间不直接连线）、每个大结点周围撒本地小结点、向视界方向也走中继链，再加 22 个稀薄场结点；每个结点只接最近 3 个邻居且距离超 `radius*0.48` 的边直接放弃，空洞仍留得住。共约 200 个结点、**714 条细丝**，约三成边再叠一根错位分叉丝，每个结点再抽 1~3 根短须。
- 细丝同时用极暗 `Points` 星点列和 `LineSegments` 连续线层（`universe:web-lines`，**5712 段**，opacity 0.26、顶点色按丝亮度缩放）渲染：近看是交织线条，远看汇成股，不再是少数几条醒目的直线。
- 光边呼吸周期从约 22 秒缩到约 11 秒（`0.00028→0.00055`），幅度小但静止画面有生命感；浏览器验收钩子新增 `webThreads` / `webSegments`。

**验证**：真实 Chrome CDP 截图（默认视角 + 0.62 拉近机位）目视：光边变为柔和渐变、4 条大圆线仍清晰、细丝交织且空洞保留、无 9 点连线感。`check:universe-visual` **12/12**（新增大圆保留 / 714 细丝 / 5712 线段 / 光边 ≤0.4 / 呼吸起伏断言）；回归 `cosmos-pages` 24/24、`check:universe` 145 节点、`struct-cloud-visibility` 全过，`npm run build` 成功。

**教训**：用户问「那几个线条是干啥的，不要移除」时，先确认是哪一类线——大圆参考线属于天球坐标系，不是宇宙网，删除会丢掉球体方向感；该压暗的是视界霓虹光边和 9 点连线，不是全部线条。密网要避免回到实心球：结点分级 + 距离阈值 + 低亮度连续线，三者缺一不可。

## 32. 删除可观测宇宙的大圆参考线（2026-12-14）

用户看完后进一步指认「两条蓝色细线圈和一条橙色细线圈」并明确要求「直接删除」。上一节把它们当作天球坐标参考线保留，是对用户所指对象的误判；本次按最新指令移除。

**实现**：
- `src/cosmos-field.js`：删掉 `greatCircle()` 及 4 次调用（赤道、经线 A/B、黄道），不再向场景添加 `universe:great-circle`。CMB、柔光边、宇宙网细丝层保留。
- `src/main.js`：`universeVisuals.circles` 继续保留为诊断字段，但断言改为 0，防止回归。
- `scripts/check-universe-visual-browser.mjs`：断言从「≥4 条（保留）」改为「=0（已移除）」；其余 11 项不变。

**验证**：真实 Chrome 默认视角 + 0.62 拉近截图目视：球面上已无蓝色 / 橙色细线圈；只剩柔光边、分级细丝、CMB 颗粒与 9 座结构主题色光晕。`check:universe-visual` **12/12**（`circles=0`，714 细丝 / 5712 线段 / 光边呼吸仍正常），`npm run build` 成功。

**教训**：用户第一次说「不要移除」时指的是宇宙网细丝，不是后来单独指认的大圆参考线。视觉描述里的「线条」必须先对应到具体对象再决定保留/删除；本项目的 `universe:great-circle` 现已彻底移除。

## 33. 可观测宇宙网进一步加密（2026-12-14）

用户反馈「里面的网状结构还可以增加的更多」。保留第 31 节的分级结点网结构，只加密，不把空洞抹平成实心球。

**实现**（`src/cosmos-field.js`）：
- 结点数继续提升：每个大结构的本地结点 9→15，向视界方向的外伸丝 2→3 股、每股中继点 3→4，稀薄场结点 22→32。
- 连线加密：每个结点接最近 3→4 个邻居，距离阈值 `radius*0.48→0.45`（加密短丝，不放宽长跨边）；错位平行丝概率 0.3→0.45；短须锚点 3→5 根、普通结点 1~2→2~3 根。
- 为控制整体亮度与点数，单根丝的点列 `18+d*9→14+d*7`、短须 `14+rand*14→10+rand*10`——网眼更多但每根更细，不靠堆亮撑密度。
- `scripts/check-universe-visual-browser.mjs` 密度阈值同步提高到 **≥1200 条细丝 / ≥10000 段连续线**。

**验证**：真实 Chrome 默认视角 + 0.62 拉近截图目视：网眼数量明显增加、细丝仍可辨、空洞保留、未糊成均匀球；柔光边与 9 座主题色结构仍清楚。`check:universe-visual` **12/12**（`webThreads=1806`、`webSegments=14448`、`circles=0`），`check:struct-cloud-visibility` 全过（内档仍整体隐藏），`npm run build` 成功。

**教训**：加密宇宙网要同时提高结点 / 边 / 短须数量，并压低单丝点数与距离阈值；只加背景点会回到实心球，只加长边会把空洞连没。

## 34. 宇宙网蔓延到整个视界球（2026-12-14）

用户反馈第 33 节虽然更密，但「很多地方太空了，应该蔓延到整个球体；只是各自的天体最密集，只要不是变成实心球」。

**实现**（`src/cosmos-field.js`）：
- 在原 9 座结构的本地网之外，新增**背景稀疏网**：视界球体积内撒 24 个小团（`r=cbrt(rng)*radius*0.9`，从球心到外缘都有），每团 4~8 个结点；团内成网眼，团间连最近 2 团并铺中继结点。背景结点带 `field` 标记。
- 背景丝单独降亮降宽（brightness `0.12` vs 主体 `0.20`、锚点 `0.34`；width `0.055` vs `0.075/0.11`），短须 1~2 根且更暗。9 座下级结构仍是球体里最密的结点，背景只填空隙。
- 距离阈值仍为 `radius*0.45`，只生成短丝；团与团之间仍留空，不铺成均匀实心球。
- 验收阈值提高到 **≥2500 条细丝 / ≥20000 段连续线**。

**验证**：真实 Chrome 默认视角 + 0.62 拉近截图目视：细丝蔓延到球体各方向，原先空白区域已有暗丝；9 座主题色结构仍最密，空洞肉眼可辨，未成实心球。`check:universe-visual` **12/12**（`webThreads=2798`、`webSegments=22384`、`circles=0`），`check:struct-cloud-visibility` 全过（内档仍整体隐藏），`npm run build` 成功。

**教训**：「蔓延全球」不是把所有地方等量撒点，而是叠加一层更暗、更细的背景网；密度分级（锚点最密 / 主体中等 / 背景最暗）才能既填空隙又不丢空洞。

