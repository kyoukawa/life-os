# 交付目标

总目标：将生活 OS 做成可离线运行的 Android APK，并作为 MIT 开源项目发布到 GitHub。

第二阶段目标：用 Tailscale Funnel 把 Web 版挂到公网子路径，提供可选的令牌快照服务，Web 与 Android 两个产物都可用。

## 分工

- 集成 Agent：Android 容器、原生文档导入导出、返回键、构建、测试与发布。
- 文档 Agent：README、LICENSE、隐私政策、贡献说明、GitHub CI；仅修改文档与 workflow。
- 审查 Agent：只读审查 Android 桥接、数据保护和生命周期，不修改业务代码。

## 验收

- [x] 检测 JDK 21、Android SDK 36。
- [x] 创建 Capacitor Android 工程，内置 Web 资源，无远程 server.url。
- [x] Android 文档选择器备份导入导出、系统返回键和恢复计时接入完成（待真机验证）。
- [x] Web 10 项单元测试、全部浏览器 E2E 和生产构建通过。
- [x] Android APK 编译成功并通过 apksigner v2 签名验证。
- [x] 排除个人记录、APK、签名密钥、SDK 本机路径和 Agent 会话。
- [x] 许可证、隐私说明、构建与使用文档齐全。
- [x] GitHub 公开仓库推送成功：<https://github.com/kyoukawa/life-os>（MIT，main 分支）。

## 第二阶段验收

- [x] `server/index.mjs` 零依赖静态托管 + 令牌快照，仅监听 127.0.0.1。
- [x] `npm run build:web` 以 `/life-os/` 为 base 构建到 `dist-web/`，SW 与 manifest 使用相对路径。
- [x] Funnel `--set-path=/life-os` 挂载到 `https://node.tailedc20c.ts.net:10000/life-os/`，原有根路径服务未受影响。
- [x] 设置页新增「服务器快照」：地址、令牌、测试连接、上传、恢复。
- [x] `tests/server.test.mjs` 覆盖鉴权、校验失败保留旧快照、历史轮换、路径穿越与安全响应头。
- [x] 公网地址实测：加载、SW 子路径作用域、离线重载、上传/恢复、导入前快照保留。
- [x] 修复 SW 预缓存 `addAll` 重复 URL 导致安装失败（`InvalidStateError`）。
- [x] Android APK 重新构建并安装到真机（真机 UI 交互待解锁后补测）。
- [ ] 真机 SAF 导出/导入、返回键、进程重建仍未验收。

## 第三阶段目标：充分产品测试与公开报告

总目标：在无法解锁真机的前提下，尽可能用可复现的自动化测试覆盖 Web、服务端与 Android 构建产物，并把测试报告作为仓库文档公开；真机未验证项必须如实标注。

### 分工（多 Agent，互不重叠写入）

- 功能 Agent A：多视口 / 键盘 / 可访问性 E2E，写入 `tests/e2e-responsive.mjs`、`tests/e2e-a11y.mjs`。
- 数据 Agent B：模型、校验、财务口径边界用例，写入 `tests/model-edge.test.mjs`。
- 服务端 Agent C：鉴权、限流、并发、大载荷、路径与响应头加固用例，写入 `tests/server-hardening.test.mjs`。
- 审查 Agent D：只读审查安全、隐私、可访问性与数据安全，写入 `docs/review-agent.md`。
- 集成 Agent（主）：运行全部测试、修复真实缺陷、汇总日志。
- 报告 Agent E：仅依据集成 Agent 提供的真实日志撰写 `docs/product-test-report.md`。

### 验收

- [x] 新增测试全部可重复运行，失败即视为缺陷而非"预期内"：`npm test` 80 项、`npm run test:e2e` 16 项、`test:e2e:responsive` 28 项、`test:e2e:a11y` 11 项、部署实例 6 项，共 141 项通过，0 跳过。
- [x] 缺陷修复后补充回归用例：A-01~A-06、B-001、C-01~C-06 全部修复，原先"仅记录/跳过"的用例改为强制断言。
- [x] 报告区分"自动化已验证 / 真机未验证 / 已知限制"：见 `docs/product-test-report.md`。
- [x] 报告与代码提交到 GitHub 公开仓库，并可在 README 找到入口（提交 `10f5ef4` 已推送，README「开发与 Web 测试」有链接）。

### 第三阶段结果

- 报告：[docs/product-test-report.md](docs/product-test-report.md)，README「开发与 Web 测试」有链接。
- Agent E 因模型服务连续返回 500 未能生成报告，主控 Agent 依据本轮真实日志撰写，并按日志核对每一项数字。
- Android 真机屏幕全程锁定，未能复测 SAF 文件读写、返回键与进程重建；仅完成 APK 静态校验与覆盖安装成功。`tests/android-cdp-functional.mjs` 在锁屏下连接 WebView devtools 超时，不作为通过依据。
- 新增可复用脚本：`tests/deployed.mjs`（部署实例检查）、`tests/android-cdp-functional.mjs`（锁屏下的 DOM 功能检查）。

## 第四阶段目标：AI MCP 控制

总目标：让本地 AI 客户端（Claude Desktop / Cursor / Pi 等）通过 MCP 读写生活 OS 的服务器快照，而不是只做展示。

### 分工

- 存储 Agent（主）：把快照读写从 HTTP 服务抽出为 `server/store.mjs`，供 HTTP 与 MCP 共用，保证原子写入、历史轮换、`validateState` 校验一致。
- 协议 Agent（主）：实现 `server/mcp.mjs`：stdio + JSON-RPC 2.0、`initialize` / `ping` / `tools/list` / `tools/call`、16 个工具、只读模式、参数校验与中文错误。
- 测试 Agent（主）：`tests/mcp.test.mjs` 13 项，覆盖握手、工具清单、空库写入、增删改查、9 类非法输入、财务口径一致、习惯连击、记录搜索、历史恢复与路径穿越、只读拦截、并发写入、与 HTTP 共库、损坏快照不崩溃。
- 文档 Agent（主）：`docs/mcp.md` + README 章节，写清"非实时同步、需手动上传/恢复"的同步模型与真实验证范围。

### 验收

- [x] `npm test` 93 项全部通过（原 80 项 + MCP 13 项），0 跳过、0 失败。
- [x] 服务端重构后原接口测试不回退：`tests/server.test.mjs`、`tests/server-hardening.test.mjs` 20 项通过（含"写入失败不破坏旧文件"返回 500 的回归）。
- [x] MCP 与 HTTP 共用同一份快照：MCP 写入的文件可被 `createStore` 读取并通过校验，`source` 记为 `mcp`。
- [x] 真实 MCP 客户端连接成功：`pi mcp list` 显示 `lifeos: connected, 16 tools`，工具名与描述正常枚举。
- [x] 文档明确不谎报：写明未在 Claude Desktop / Cursor 实跑、未在交互式会话中让模型真正调用工具、无多客户端并发与超大状态耗时数据。

### 第四阶段结果

- 新增文件：`server/store.mjs`（共用存储）、`server/mcp.mjs`（MCP 服务器）、`tests/mcp.test.mjs`（13 项）、`docs/mcp.md`。
- `server/index.mjs` 改为复用 store，接口行为不变；`npm run mcp` 为启动脚本。
- 同步模型仍是手动的：AI 改动需在 App 里「从服务器恢复」，App 改动需「上传到服务器」，不做实时双向同步。

## 已知限制

已通过 ADB 安装到一台 Android 17 真机，完成启动、任务新增/完成/刷新持久化、测试任务定向清理与各模块布局冒烟测试。修复了小屏侧栏设置入口不可达的问题，并增加 Web 回归用例。系统文件选择器可以打开，但实际文件读写、系统返回键、进程重建及其他设备尚未完成验收；手机自动锁屏时暂停交互，不绕过安全锁屏。详细记录见 [Android 测试记录](docs/android-testing.md)。没有云同步或后台计时通知。

## 多 Agent 审查结果

独立文档 Agent 完成开源文档和 CI 示例（发布凭据缺少 `workflow` 权限，示例放在 `docs/`，尚未启用）；只读审查 Agent 发现三项问题，集成 Agent 已修复：

- 导出 JSON 先写应用私有临时文件，仅将小文件标识存入 Activity 状态，避免大 Bundle。
- 监听 `appRestoredResult`，复用校验、确认和快照流程处理进程重建后的备份结果。
- 清空数据时同时移除 `life-os:before-import`，存储失败不再显示成功。
