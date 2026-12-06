# 生活 OS · v0.2.0

本地优先的中文个人生活工作台，使用 React 19、TypeScript、Vite 和 Capacitor 8。无需账号、数据库服务或付费 API。

**Android 版将 Web 资源打包在 APK 内，首次启动即可离线使用，不依赖电脑服务。** Web 版也可独立运行；生产构建首次访问并完成缓存后支持离线重载。

> 当前为早期测试版，已在一台 Android 17 真机验证安装、启动、任务持久化与模块布局；备份实际文件读写、返回键和其他设备兼容性尚未完成验收（见 [Android 测试记录](docs/android-testing.md)）。默认构建产物使用 debug 签名，仅用于测试；正式 release 签名与发布流程尚未就绪，未签名的 release 也不是可直接分发的正式版本。不要把本项目作为唯一的数据存储。

## 快速开始：Web

准备 Node.js 24 和 npm，然后克隆公开仓库：

```bash
git clone https://github.com/kyoukawa/life-os.git
cd life-os
npm ci
npm run dev
```

打开 http://127.0.0.1:5173，按 `Ctrl+C` 停止。预览生产构建：

```bash
npm run build
npm run preview
```

想在浏览器以外访问（手机、其他电脑），可用自带的服务端把构建发布到你自己的域名或 Tailscale Funnel 子路径，并用令牌手动备份快照，见 [自建服务器与公网访问](docs/server-hosting.md)。

开发和预览服务仅绑定本机。固定使用同一地址：`localhost` 与 `127.0.0.1`、不同端口、不同浏览器的数据空间相互独立。开发模式不注册离线缓存；Web 离线缓存要求 HTTPS 或 localhost 等安全上下文。

## 构建 Android 测试 APK

环境要求：

- Node.js 24、npm。
- **JDK 21**，设置 `JAVA_HOME`。
- Android SDK，安装 **Android API 36**（`platforms;android-36`）、**Build Tools 36.0.0** 和 command-line tools，接受 SDK 许可。
- 设置 `ANDROID_HOME` 指向 SDK（脚本也接受 `ANDROID_SDK_ROOT` 或已有的 `android/local.properties`）。
- `compileSdk` / `targetSdk` 为 **36**；`minSdk` 为 **24（Android 7.0）**。这只是配置下限，不代表已验证所有设备。

在仓库根目录执行：

```bash
npm ci
npm run android:build
```

命令先执行 Web 构建和 Capacitor 同步，再通过 Gradle `assembleDebug` 生成 APK，复制到：

```text
artifacts/life-os-debug.apk
```

这是 **debug-signed 测试包**，不是商店 release。构建依赖首次下载通常需要网络，但安装后的应用日常使用无需联网。可用 `npm run android:open` 打开 Android Studio 工程；仅同步资源可用 `npm run android:sync`。不要将签名密钥、个人备份或本地数据提交到仓库。

## 当前功能

| 模块       | 能力                                                                                 |
| ---------- | ------------------------------------------------------------------------------------ |
| 今日工作台 | 任务、习惯、今日专注、生活成本、自由储备、重要日子、84 天专注热图                    |
| 任务与计划 | 增删改、日期、领域、优先级、筛选、搜索、关联专注                                     |
| 专注时光   | 15 / 25 / 45 / 60 分钟、暂停与继续、提前结算、废弃、历史；重新打开时按时间戳恢复结算 |
| 习惯养成   | 新增、删除、当日打卡与撤销、连续天数、累计天数、最近 7 天状态                        |
| 日常账本   | 支出、日期、分类、搜索、预算、大件按天摊销                                           |
| 我的资产   | 人民币手动余额、负债、稳定与非稳定资产区分；微信零钱/零钱通/小金罐等常用账户一键预填 |
| 自由指南针 | 稳定资产净额与日均成本计算、一年方格、计划消费试算                                   |
| 随手记录   | 想法 / 日记 / 阅读分类、纯文本编辑、搜索、删除                                       |
| 设置与备份 | 称呼、预算、JSON 导入导出与校验、可选服务器快照、演示数据、清空、存储异常提示        |

首次启动显示**演示数据**，不是真实记录；可在「设置与备份」清空后开始使用。

### 计算口径

- 现金支出按付款日期统计整笔金额；日常消费计入当天成本，大件从付款日（含）开始按 `金额 ÷ 分摊天数` 每天计费，周期结束后停止。
- 日均成本为本月 1 日至今天（最多近 30 天）的每日成本平均值；包含上月购买且仍处于使用周期的大件。
- **未记账的日期按 0 计算**，记录不全会高估自由天数。
- 自由天数为 `max(0, 稳定资产净额) ÷ 日均成本` 向下取整；成本为 0 时显示 `—`。
- 欠款可用负数账户录入；需要从自由储备扣除时，应勾选「计入稳定资产」。
- 不接行情，不计通胀、未来收入和资产价格变化，不构成投资建议。

## 数据、备份与隐私

- Android 数据保存在应用 WebView 的本地 `localStorage`；Web 数据保存在当前站点的 `localStorage`，主键为 `life-os:v1`。**应用未对记录或 JSON 备份进行加密。**
- **卸载 Android 应用、清除应用数据会丢失本地记录**；清理浏览器数据、隐私模式或更换浏览器也可能丢失 Web 数据。请定期导出到应用之外，并验证备份可读取。
- Android 导入 / 导出通过原生 **Storage Access Framework（SAF）系统文档选择器**，不申请广泛文件访问权限。用户自行选择文件及保存目的地；若选择云盘等文档提供方，该提供方可能上传文件，这不属于应用内云同步。
- 没有账号、云同步或遥测。默认情况下应用不会联网。只有你在「设置与备份 → 服务器快照」里填写自建服务器地址与令牌并主动上传时，整份记录才会发送到你自己的服务；不填写就不联网。
- Android 声明的 `INTERNET` 权限用于 Capacitor/WebView 本地资源与桥接环境，本身不代表应用上传数据或主动访问外网，也不等于网络隔离保证。
- 服务器快照同样**不加密**，且令牌只保存在本机 `localStorage`，不在 JSON 备份内。细节见 [自建服务器与公网访问](docs/server-hosting.md)。
- Android 设置了 `allowBackup="false"`，尽力禁用系统备份；部分 OEM 的设备迁移行为仍可能不同，不能承诺所有设备都绝不复制数据。
- 导入校验通过后才替换数据；旧数据会额外保存在同一存储的 `life-os:before-import`，不是独立备份。发现数据损坏会暂停自动保存，可先导出原始数据。
- 同一浏览器多标签页可接收存储更新，但不合并并发编辑冲突；建议只在一个标签页编辑。

完整说明见 [PRIVACY.md](PRIVACY.md)。不要将备份、个人数据或含私人信息的截图公开上传。

## 用 AI 客户端读写（MCP）

`server/mcp.mjs` 是一个零依赖的本地 MCP 服务器，让 Claude Desktop、Cursor、Pi 等 AI 客户端通过 stdio 查看并修改**服务器快照**：总览财务、列任务、记支出、打卡、写记录、恢复历史快照，共 16 个工具。

```bash
npm run mcp                       # 启动，数据目录默认 server/data
node server/mcp.mjs --read-only   # 只读模式：拒绝一切写入
```

客户端通用配置：

```json
{
  "mcpServers": {
    "life-os": {
      "command": "node",
      "args": ["C:/Users/chuan/projects/life-os/server/mcp.mjs"]
    }
  }
}
```

**它不是实时同步**：AI 改完需在 App 里「设置与备份 → 从服务器恢复」；你在 App 里改完需「上传到服务器」后 AI 才能看到。工具清单、安全说明与已验证范围见 [docs/mcp.md](docs/mcp.md)。

## 开发与 Web 测试

```bash
npm test                # 模型、校验、财务公式、服务端接口与 MCP 协议（93 项）
npm run build           # TypeScript 检查 + Vite 生产构建
npm run build:web       # 子路径部署用的构建，输出 dist-web/
npm run test:e2e        # Web 浏览器端到端测试，不是 Android 原生测试（17 项）
npm run test:e2e:responsive  # 七种视口 + 键盘操作（28 项）
npm run test:e2e:a11y        # 可访问性与对比度（11 项）
```

最近一轮的真实测试结果、缺陷清单与未验证项见 **[产品测试报告](docs/product-test-report.md)**（v0.3.0：自动化 142 项全部通过、0 跳过；Android 原生备份链路仍未在真机验收）。

E2E 使用 `playwright-core`，需自行安装 Chromium / Chrome / Edge，必要时通过环境变量 `BROWSER_PATH` 指定可执行文件。测试启动临时本机 5178 端口服务，使用隔离的浏览器上下文，生成 `screenshots/desktop.png` 和 `screenshots/mobile.png`；请保留在本地，不上传截图或个人数据。

Web E2E 涉及任务、习惯、资产、支出、笔记、专注、备份、损坏数据保护、多标签页、离线重载与移动布局。**这些测试不能替代 Android 真机上的 SAF、返回键、生命周期及兼容性验证。** 本应用 debug WebView 的可选真机冒烟脚本为 `tests/android-smoke.mjs`，连接方法、已测范围及未测项见 [Android 测试记录](docs/android-testing.md)。

仓库本地备有 GitHub Actions 工作流草稿（Ubuntu / Node.js 24：类型检查、格式检查、`npm run build`、`npm run build:web`、`npm run test:all`、`npm run test:e2e:all`，再用 JDK 21 和 Android API 36 构建 debug APK），但**尚未推送、也从未运行**：当前 GitHub 令牌缺少 `workflow` 权限。取得该权限后仍需先跑一次，以实际结果为准。它不运行 Android 设备测试，也不使用 release 签名密钥。

## 当前边界

- 没有云同步、账号、银行 / 微信 / 交易所连接、自动记账或 iOS 工程。
- **没有后台通知、推送或后台响铃**；离开应用后在下次打开时恢复或结算专注，不是系统级后台番茄钟。
- 账本仅记录支出，资产余额手动维护，不与支出自动扣款联动。
- 笔记仅纯文本，可保存 Markdown 原文但不渲染，无附件。
- 重要日子仅一次性公历日期，不支持农历或每年自动重复。
- Web 与 Android 存储不共享，可通过 JSON 备份手动迁移；不兼容原 SELF OS 备份，不读取或修改 Obsidian 知识库。
- Web 版本可通过自建服务托管在任意子路径，也可用 Tailscale Funnel 暴露到公网；服务端只做静态托管与单令牌快照，不是多用户云服务。
- Web 离线应用壳缓存不包含个人记录；更新缓存时需维护 `public/sw.js` 中的缓存版本。`vite preview` 不是生产托管服务。

## 结构与参与

- `src/main.tsx`：界面与应用状态；`src/model.mjs`：可测试的业务逻辑。
- `src/platform.ts`：Web 下载、Android 原生备份桥接、可选服务器快照接口。
- `server/index.mjs`：零依赖静态托管与令牌快照服务；`server/store.mjs`：HTTP 与 MCP 共用的快照存储；`server/mcp.mjs`：本地 MCP 服务器。
- `scripts/build-web.mjs`：子路径构建。
- `docs/server-hosting.md`：自建服务器与 Tailscale Funnel 部署说明。
- `docs/mcp.md`：AI 客户端（MCP）接入说明与工具清单。
- `docs/product-test-report.md`：最近一轮产品测试报告（结果、缺陷、未验证项）。
- `android/`：Capacitor Android 工程与 SAF 插件。
- `scripts/build-android.mjs`：debug APK 构建与复制。
- `public/sw.js`：仅 Web 使用的离线应用壳缓存。
- `tests/`：模型测试、服务端接口测试和 Web E2E。

贡献方式见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可与致谢

本项目采用 [MIT License](LICENSE)，Copyright (c) 2026 kyoukawa；第三方依赖保留各自许可。

产品方向参考 [YouMingKaMi/SELF_OS_public](https://github.com/YouMingKaMi/SELF_OS_public) 的公开 README，独立实现，非其官方版本或完整复刻；未复制其源代码或截图。图标来自 [Lucide](https://lucide.dev/)（ISC License）。
