# 生活 OS 产品测试报告（v0.2.0）

本报告记录本轮对生活 OS 的实际测试：Web 构建、Tailscale Funnel 部署实例、零依赖 Node 服务端、Android 打包产物。所有数字都来自本轮真实运行的命令输出；跑不通的部分明确标注为未验证，不做推断。

被测对象：

| 对象     | 说明                                                                                   |
| -------- | -------------------------------------------------------------------------------------- |
| 源码     | `main` 分支，基线提交 `181377c` 之上新增 MCP 服务端与存储层（v0.3.0）                  |
| Web 构建 | `npm run build`（`dist/`）、`npm run build:web`（`dist-web/`，子路径 `/life-os/`）     |
| 部署实例 | `https://node.tailedc20c.ts.net:10000/life-os/`（Tailscale Funnel → `127.0.0.1:4180`） |
| 服务端   | `server/index.mjs` + `server/store.mjs`（共用存储）+ `server/mcp.mjs`（MCP），零依赖   |
| Android  | `artifacts/life-os-debug.apk`，`io.github.kyoukawa.lifeos` 0.3.0，debug 签名           |

## 1. 环境

| 项               | 值                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Node             | v26.13.1                                                                                                                 |
| npm              | 随 Node 附带版本                                                                                                         |
| JDK              | 21（`C:/Users/chuan/tools/jdk-21.0.13.1+2`）                                                                             |
| Android SDK      | platform 36 / build-tools 36.0.0 / platform-tools 37.0.3                                                                 |
| Android 编译参数 | compileSdk 36、minSdk 24、targetSdk 36                                                                                   |
| 浏览器           | 系统 Chrome（`C:/Program Files/Google/Chrome/Application/chrome.exe`），Playwright 通过 `playwright-core` 复用，不加依赖 |
| 真机             | PLZ110 / Android 17，序列号 `3B162T00H3S00000`，屏幕 348×755                                                             |
| 本轮约束         | 真机屏幕全程锁定（`mWakefulness=Dozing`）。未解除锁屏、未改动任何安全设置                                                |

## 2. 方法与结果

自动化全部通过，0 跳过。

| 层级         | 命令                                                    | 用例 / 通过                  | 覆盖内容                                                                                                                                                         |
| ------------ | ------------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 模型与数据   | `npm test`                                              | 93 / 93（fail 0，skipped 0） | 状态校验、习惯连击、账本摊销、自由天数、导入导出、损坏数据保护、服务端 API 与加固项、MCP 协议与工具行为                                                          |
| 浏览器 E2E   | `npm run test:e2e`                                      | 17 / 17                      | 演示数据、任务增改删、习惯打卡、支出与摊销、资产、自由试算、笔记 XSS 转义、专注计时与结算、导出/导入/清空、跨标签页同步、离线重载、手机导航与横向布局            |
| 多视口与键盘 | `npm run test:e2e:responsive`                           | 28 / 28                      | 1920×1080、1366×768、1024×768、768×1024、390×844、347×715、320×568 七种视口，每种 4 项：无横向溢出/关键卡片不重叠、导航可达、设置页可达、Tab 焦点与 Enter/Escape |
| 可访问性     | `npm run test:e2e:a11y`                                 | 11 / 11                      | 16 个页面/弹窗/toast 状态：语言、标题、accessible name、重复 id、弹窗命名与初始焦点、图像与图标名称、标题层级、表单 label、对比度、运行时异常                    |
| 部署实例     | `DEPLOY_URL=… DEPLOY_TOKEN=… node tests/deployed.mjs`   | 6 / 6                        | 子路径加载、Service Worker 作用域、断网重载、服务端快照上传/取回/导入前快照、无运行时异常                                                                        |
| Android 产物 | `apksigner verify -v`、`aapt2 dump badging`、`unzip -l` | 见 §5                        | 签名方案、包名与版本、权限、内嵌资源、是否泄漏源码映射或密钥                                                                                                     |

合计自动化检查 155 项，全部通过（模型与数据 93、E2E 17、多视口 28、可访问性 11、部署 6，其中部署实例需自备地址与令牌，本轮已在公网实例跑通）。E2E 截图输出在 `screenshots/desktop.png`、`screenshots/mobile.png`。

对比度抽检的 5 处正文/说明文本实测为 4.867、11.606、5.188、5.188、4.708，均不低于 4.5。

### Android 真机

| 项目                            | 结果                                                                                                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `adb install -r` 覆盖安装新构建 | 成功                                                                                                                                                                                      |
| APK 静态校验                    | v2 签名有效、1 个签名者、`assets/public` 9 个文件、大小 4,357,496 字节、产物内无 `.map`/`server/`/`tests/`/密钥文件                                                                       |
| 打包版运行时                    | 之前的构建（v0.2.0，屏幕解锁时）已验证：从 `https://localhost` 加载、未注册 Service Worker、无横向溢出、任务新增/完成、WebView 重载后数据保留                                             |
| 本轮真机交互                    | **未完成**。屏幕锁定期间 WebView devtools 端口可达但 `visible:false`，随后连接超时（`tests/android-cdp-functional.mjs` TimeoutError），因此布局、手势、原生文件选择器与返回键本轮均未复测 |

## 3. 缺陷清单与处理

严重级别：P0 阻断 / P1 严重 / P2 一般 / P3 轻微。测试 Agent 的原始记录见 `docs/findings-a.md`、`docs/findings-b.md`、`docs/findings-c.md`、`docs/review-agent.md`。

### 3.1 已修复（本轮，含回归用例）

| ID    | 级别 | 问题                                                                              | 修复位置                                                                                                     | 回归验证                                                                                 |
| ----- | ---- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| C-05  | 高   | 并发 PUT 共用同一临时文件名，20 并发实测 7 成功 / 13 返回 500（未观察到文件损坏） | `server/index.mjs` `writeAtomic()` 唯一临时名 + `writeChain` 串行化                                          | `tests/server-hardening.test.mjs` 改为强制断言「20 个合法并发 PUT 全部 200」，实测 20/20 |
| C-03  | 中   | 超限 `Content-Length` 不预检，需等请求体读完才拒绝                                | `server/index.mjs` `readBody()` 先判 `MAX_BODY` 后 413 + `req.resume()`                                      | 断言请求不超时且返回 413                                                                 |
| C-04  | 低   | 畸形百分号编码导致 500                                                            | `server/index.mjs` `serveStatic()` 解码 try/catch → 400「请求地址无效」                                      | 断言 400                                                                                 |
| C-06  | 低   | SPA 路由带末尾斜杠时 404，与无斜杠行为不一致                                      | `server/index.mjs` `serveStatic()` 归一化 `rel.replace(/\/+$/, '')`                                          | 断言 `/tasks/` 与 `asset/` 均 200                                                        |
| C-01  | 低   | 令牌前置空白被 `trim` 后仍通过                                                    | `server/index.mjs` `tokenOk()` 严格 `Bearer <token>` 契约                                                    | 断言 401                                                                                 |
| C-02  | 低   | 已知端点用错方法返回 404                                                          | `server/index.mjs` `handleApi()` 405 + `Allow` 头                                                            | 断言 405 与 `Allow`，未知接口仍 404                                                      |
| B-001 | 中   | 自由天数浮点下取整误差（0.3/0.1 = 2.9999999999999996 → 2）                        | `src/model.mjs` 取整加 `1e-9` 容差                                                                           | `tests/model-edge.test.mjs` 跳过用例恢复为正式断言                                       |
| A-02  | 中   | 多个可点目标小于 32×32（勾选框 17×17、习惯 27×27、图标按钮 30×30 等）             | `src/style.css`：`.check` 改为 32×32 命中区内嵌 17px 视觉方框，`.habit-check` 32px，图标/文字按钮 `min-width | min-height: 32px`                                                                        | 多视口用例改为硬性断言，七种视口均无小于 32×32 的目标 |
| A-03  | 中   | 装饰性图标 SVG 无 `aria-hidden`，被读屏当作无名图像                               | 新增 `src/a11y.ts`，`hideDecorativeIcons()` 统一标记并在 DOM 变更后重复应用                                  | 断言「每个 img/svg 有名称或 aria-hidden」                                                |
| A-04  | 中   | 标题层级 h1 → h3 跳级                                                             | 卡片标题改 `h2`、细节标题改 `h3`（`src/main.tsx`、`src/style.css`）                                          | 断言「标题层级从 h1 开始且不跳级」                                                       |
| A-05  | 中   | 三个搜索框无 label / `aria-label`                                                 | `src/main.tsx` 加 `aria-label`：搜索任务、搜索账单、搜索记录标题或正文                                       | 断言「所有可见表单控件有 label 或 aria-label」                                           |
| A-06  | 中   | 正文与说明文字对比度不足（`--muted: #939b93` ≈ 2.9:1）                            | `src/style.css` 调整 `--muted` 及三处说明文字颜色为 `#66705f`                                                | 对比度抽检全部 ≥ 4.5，用例由「仅记录」改为断言                                           |
| A-01  | P3   | 768px 宽时无移动导航按钮（断点 760px）                                            | `src/style.css` 抽屉与菜单按钮断点统一为 900px                                                               | 768×1024 用例通过                                                                        |
| —     | 高   | Service Worker 安装失败：`cache.addAll` 因重复 URL 抛 `InvalidStateError`         | `public/sw.js` 用 `Set` 去重预缓存列表，缓存版本 `life-os-shell-v3`                                          | 离线重载用例通过                                                                         |

### 3.2 设计取舍与保留项

| ID               | 现状 | 说明                                                                                                                                            |
| ---------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| C-07（限流）     | 保留 | Funnel 反代后所有请求都来自 `127.0.0.1`，60 次/分钟是全局额度而非按用户。对单人自托管是防误用手段，不是暴力破解防护；令牌为 32 位十六进制随机值 |
| 快照未加密       | 保留 | 服务器上的快照是明文 JSON。文档已提示把它放在可信位置，令牌只存在浏览器 `localStorage`，不进备份文件                                            |
| 浏览器自动化边界 | 保留 | `playwright-core` 复用系统 Chrome，不引入新依赖；CI 里需显式提供 `BROWSER_PATH`                                                                 |

### AI MCP 控制（v0.3.0 新增）

| 项目       | 结果                                                                                                                                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 实现       | `server/store.mjs`（HTTP 与 MCP 共用快照存储）、`server/mcp.mjs`（stdio JSON-RPC 2.0，16 个工具，可选 `--read-only`）                                                                                                                                        |
| 协议测试   | `node --test tests/mcp.test.mjs` 13 / 13 通过：握手、ping、tools/list、空库写入、任务增删改查、9 类非法输入拒绝、财务口径与 `finance()` 一致、习惯打卡与连击、记录搜索、历史快照恢复与路径穿越拒绝、只读拦截、5 条并发写入不丢、与 HTTP 共库、损坏快照不崩溃 |
| 服务端回归 | `tests/server.test.mjs` + `tests/server-hardening.test.mjs` 20 / 20 通过；重构期间出现的「写入失败应 500 却返回 422」已修正为显式校验后再写盘                                                                                                                |
| 真实客户端 | Pi 的 MCP 客户端连接成功：`pi mcp list` 显示 `connected, 16 tools`，工具名与描述正常枚举                                                                                                                                                                     |
| 未验证     | Claude Desktop / Cursor 实跑；交互式会话中让模型真正调用工具；多客户端并发写；超大状态的响应耗时                                                                                                                                                             |

## 4. 未验证与已知限制

以下项目本轮**没有**得到验证，不能视为通过：

1. **真机原生备份链路**：导出文件实际写入 Downloads、重新导入、导出/导入取消、系统返回键、进程被回收后的恢复，全部未在真机上复测（屏幕锁定）。
2. **真机布局与手势**：锁屏状态下 WebView 不可见，`visible:false` 后 devtools 连接超时，触摸、滚动、软键盘顶起均未验证。仅完成 APK 静态校验与安装成功。
3. **设备与系统覆盖**：只测过一台 PLZ110 / Android 17；其他 Android 版本、OEM 定制系统、平板、折叠屏、深浅色模式未测。
4. **iOS**：未构建、未测试。
5. **发布签名**：当前只有 debug 签名，`versionCode=1`，不可上架；keystore 未创建也未入库。
6. **CI**：`.github/workflows/ci.yml` 是草稿，因 GitHub 令牌缺少 `workflow` 权限从未推送，也从未运行过。任何「CI 通过」的说法都不成立。
7. **多用户与同步**：无账号体系、无自动同步、无冲突合并，快照是手动覆盖式上传。
8. **其他未实现能力**：后台计时提醒、银行/微信账单导入、Markdown 渲染、跨设备实时同步。
9. **AI 控制是手动的**：MCP 只读写服务器快照，不与浏览器实时同步；AI 改完要在 App 里「从服务器恢复」，App 改完要「上传到服务器」。未在 Claude Desktop / Cursor 中实跑，也未在交互式客户端里验证模型真正调用工具。

## 5. 结论

- 数据模型、服务端 API、Web 交互、七种视口布局、可访问性基线、部署实例的离线能力与快照往返，都通过可复现的自动化检查，且 0 跳过、0 失败。
- 测试 Agent 提出的服务端并发写入、超大请求、畸形编码、路由一致性、令牌契约、财务取整以及六项前端可访问性问题都已修复，并把原先「只记录不失败」的用例改成了强制断言，防止回退。
- Android 侧目前可信的结论是：构建成功、静态产物合规、安装成功、以及上一版在解锁状态下的功能与布局验证。原生文件选择器与返回键仍需在解锁的真机上人工验收，报告不做进一步推断。

## 6. 复现方式

```bash
npm ci
npm run build            # tsc -b + vite build → dist/
npm test                 # 模型 + 服务端 + MCP，93 项
npm run test:e2e         # 17 项，需要 dist/
npm run test:e2e:responsive
npm run test:e2e:a11y
```

MCP 单独运行（使用临时数据目录，不碰真实快照）：

```bash
node --test tests/mcp.test.mjs
```

部署实例检查（会写入一条虚构快照，仅在你自己的服务器上执行）：

```bash
npm run build:web
npm run serve &
DEPLOY_URL=http://127.0.0.1:4180/life-os/ DEPLOY_TOKEN=$(node -p "require('./server/config.json').token") node tests/deployed.mjs
```

Android 冒烟（需要解锁的真机）：

```bash
adb forward tcp:9223 localabstract:webview_devtools_remote_<pid>
node tests/android-smoke.mjs           # 布局/交互
node tests/android-cdp-functional.mjs  # 仅 DOM 功能层
```

Windows 上 `BROWSER_PATH` 可指定 Chrome/Edge 路径；Linux CI 用 `/usr/bin/google-chrome`。
