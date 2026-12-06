# 功能测试 Agent A：Web 多视口、键盘与可访问性

> 状态：A-01 ~ A-06 共 6 项已在主控 Agent 修复（详见 `docs/product-test-report.md` §3.1），`tests/e2e-responsive.mjs` 与 `tests/e2e-a11y.mjs` 中原本「仅记录」的断言已改为强制断言，当前 28 + 11 项全部通过、0 跳过。

## 运行范围与复现命令

在仓库根目录执行（无新增依赖）：

```sh
node tests/e2e-responsive.mjs
node tests/e2e-a11y.mjs
```

- 使用已有 `dist/`，本次没有运行构建。responsive 仅在 `dist/index.html` 不存在时执行 `npm run build` 并打印说明；a11y 要求已有构建。
- Chrome：`C:/Program Files/Google/Chrome/Application/chrome.exe`，headless，`playwright-core`。
- 两个测试自行启动 Vite preview，分别占用 `127.0.0.1:5181` / `127.0.0.1:5182`，严格端口占用检查，`finally` 关闭浏览器并终止、等待 preview 进程退出。
- 每个视口独立浏览器上下文；所有数据均为虚构的“测试任务-A / 测试习惯-A / 测试朋友-A”等。数据只写入临时浏览器上下文，不写真实用户存储，不创建截图或下载文件。Chrome 临时 profile 由 Playwright 在关闭时清理。
- 禁用 service worker，阻止非本次 localhost origin 的请求。不访问服务器快照 API，不接触手机。
- 下列结果对应现有 dist 构建，不表示检查后续源码变动。已知问题以注释“已知缺陷（见 docs/findings-a.md …）”及明确 SKIP/INFO 报告；不修改产品代码，不把跳过规则算作通过。未匹配豁免的新问题会抛错。

## 结果与覆盖

| 文件                       | 用例/规则组 | 通过 | 已知问题跳过 |
| -------------------------- | ----------: | ---: | -----------: |
| `tests/e2e-responsive.mjs` |          29 |   28 |            1 |
| `tests/e2e-a11y.mjs`       |          11 |    7 |            4 |
| 合计                       |          40 |   35 |            5 |

触控尺寸是额外审计，不计为合规通过或上述规则组；实际输出每个不足尺寸目标的选择器、名称、宽高。

已覆盖：

- 七个视口：1920×1080、1366×768、1024×768、768×1024、390×844、347×715、320×568。
- 每个视口检查工作台、专注、设置无横向溢出（`scrollWidth <= clientWidth + 1`）、唯一可见 h1；导航到设置；顶部导航与会话、关键卡片的 boundingBox 不覆盖。
- 移动视口点击“打开导航”（768px 存在 A-01，使用可见侧栏继续其他检查）；小屏菜单还通过 Tab/Enter 打开。
- 每个视口仅用 Tab 到达“添加任务”和弹窗“保存”，检查 `:focus-visible` 与有效 outline/box-shadow；Enter 激活；初始焦点进入弹窗、Tab 保持在弹窗、Escape 关闭。
- a11y 审计 16 个状态：9 个模块、6 种新增弹窗、任务保存后的 toast。通过 ARIA 查询和 `locator.ariaSnapshot()` 检查可读名称（当前 Playwright 已移除 `page.accessibility.snapshot()`）。
- `lang=zh-CN`、非空文档标题、可见按钮/链接名称、图像名称/隐藏属性、可见表单标签、全 DOM 重复 id、标题顺序、toast 实际播报语义、六种弹窗的名称/aria-modal/初始焦点、运行时异常。
- 对比度：五个正文样本，读取计算颜色，合成透明背景，使用 WCAG sRGB 相对亮度公式，不依赖 axe。遇到不支持的渐变/图片背景会抛错而非假定白底。

## A-01：768px 不提供要求中的移动导航按钮

- **严重级别：P3（低，需求/断点不一致；侧栏仍可使用）。**
- 命令：`node tests/e2e-responsive.mjs`。
- 复现场景：768×1024，打开工作台，尝试通过“打开导航”按钮导航。
- 期望：宽度 <900 时能看到并操作“打开导航”。
- 实际：按钮计算样式为 `display: none`；现有移动样式断点是 760px，768px 仍显示桌面侧栏。
- 测试处理：仅跳过此视口隐藏菜单的要求，使用可见侧栏继续专注、设置、键盘、几何检查。如该按钮变为可见，则恢复走移动菜单。

## A-02：多个移动端触控目标小于 32×32

- **严重级别：P2（中，影响触屏操作准确性）。**
- 命令：`node tests/e2e-responsive.mjs`，查看 `INFO … 小于 32×32 的目标`。
- 复现场景：390×844、347×715、320×568 的工作台和设置页；768×1024 也执行触控审计。
- 期望：主要可点元素至少 32×32 CSS px。
- 实际（以下为 390/347/320px，宽度可随视口变化）：

| 选择器（用名称区分重复 class）        | 可读名称           | 实测尺寸 px       |
| ------------------------------------- | ------------------ | ----------------- |
| `.topbar button.icon-button`          | 本地优先说明       | 30×30             |
| `.today-tasks .text-button.muted`     | 全部任务           | 56×14.39          |
| `button.check`                        | 完成 测试任务-A    | 17×17             |
| `button.task-title`                   | 测试任务-A         | 55.5×18.69        |
| `.card-head .text-button.muted`       | 管理习惯           | 56×14.39          |
| `button.habit-check`                  | 打卡 测试习惯-A    | 27×27             |
| `.freedom-preview button.text-button` | 看看自由           | 59×16             |
| `.dates-card button.icon-button`      | 添加重要日子       | 28×28             |
| `button.add-inline`                   | 记下一个特别的日子 | 324/281/254×31.19 |
| `a.source-link`                       | 看看灵感来源       | 80×14             |

- 768px 下部分尺寸不同：全部任务/管理习惯为 60×16，任务标题为 60.55×20.39，看看自由为 55×14.39，add-inline 为 204.5×30；其余仍不足。
- 测试处理：依要求仅记录尺寸，不直接断言失败。导航抽屉打开时不把被遮挡的背景页面当成可点目标。

## A-03：装饰 SVG 未隐藏且没有可访问名称

- **严重级别：P2（中，辅助技术图像噪声）。**
- 命令：`node tests/e2e-a11y.mjs`。
- 复现场景：任意模块，例如顶部帮助按钮的 lucide 图标。ARIA snapshot 显示 `button "本地优先说明"` 下有一个无名称 `img`。
- 期望：每个 img/svg 有可访问名称，或装饰 SVG 使用 `aria-hidden="true"`。
- 实际：lucide SVG 未设置名称/隐藏属性；16 状态累计 407 个违规实例（含跨状态重复，不是 407 个独立组件）。
- 测试处理：只豁免 class 包含 `lucide` 的 SVG；新增无名称 img 或其他 SVG 仍失败。

## A-04：标题由 h1 直接跳到 h3

- **严重级别：P2（中，屏幕阅读器标题导航结构不连续）。**
- 命令：`node tests/e2e-a11y.mjs`。
- 复现场景：工作台主标题 h1 后，“今天想完成的事”直接使用 h3；设置页“让这里更像你”等同样跳级。
- 期望：标题从 h1 开始，向下最多增加一级。
- 实际：16 状态中累计 14 次 h1→h3 跳级（含弹窗/页面背景重复）。
- 测试处理：仅豁免 h1→h3；缺少起始 h1 或其他跳级仍抛错。

## A-05：三个搜索框没有有效 label/aria-label

- **严重级别：P2（中，输入框缺少稳定的描述性标签）。**
- 命令：`node tests/e2e-a11y.mjs`。
- 复现场景：进入“任务与计划”“日常账本”“随手记录”，检查 `.search input`。
- 期望：输入框关联含文字的 label，或明确 aria-label/aria-labelledby。
- 实际：外层 label 只有 SVG 和 input，没有标签文字；只有 placeholder，分别为“搜索任务…”“搜索账单…”“搜索标题或正文…”。placeholder 不是本需求要求的 label。16 状态累计 5 处实例（含弹窗背景重复）。
- 测试处理：仅豁免上述三个 placeholder 且父级 class 为 `search` 的 input。隐藏文件选择器不在辅助技术树内，其可见“导入备份”触发按钮照常检查。

## A-06：正文及备份警告对比度不足 4.5:1

- **严重级别：P2（中，影响低视力用户阅读，含备份安全提示）。**
- 命令：`node tests/e2e-a11y.mjs`，查看 `INFO 对比度抽检`。
- 复现场景：工作台介绍段落、设置与备份中的说明正文和警告。
- 期望：正文文字与计算背景的对比度 >=4.5:1。
- 实际：

| 选择器                           | 前景 RGB    | 背景 RGB    | 对比度 |
| -------------------------------- | ----------- | ----------- | -----: |
| `.page-heading p`                | 149,160,140 | 247,248,245 |  2.564 |
| `.settings-copy`（首个）         | 152,165,139 | 255,255,255 |  2.596 |
| `.settings-layout p.small.muted` | 147,155,147 | 255,255,255 |  2.857 |
| `.info-note span`（首个）        | 163,174,149 | 242,245,237 |  2.107 |
| `.task-title`（通过对照）        | 49,59,54    | 255,255,255 | 11.606 |

- 测试处理：只豁免上述四个已复现的低对比选择器；对照任务正文仍严格要求 >=4.5。本次只抽检五处，不宣称全页面配色均已检查。

## 实际执行记录

工作目录：`C:/Users/chuan/projects/life-os`。

- `node --version && pwd`（环境检查，Node v26.13.1）。
- 一次 `node --input-type=module` 内联探针：自行启动/清理 5181 preview，检查七种宽度的菜单计算样式、SVG、标题、触控尺寸、ARIA 帮助按钮和 Escape。
- `node tests/e2e-responsive.mjs`（通过，28 PASS、1 SKIP）。
- `node tests/e2e-a11y.mjs`（首次严格运行发现搜索框及对比度问题；随后只在测试中补充准确豁免，不改产品）。
- `node node_modules/prettier/bin/prettier.cjs --write tests/e2e-responsive.mjs tests/e2e-a11y.mjs docs/findings-a.md`（只格式化本 Agent 的三个文件）。
- 格式化后对两个测试再次运行，均以退出码 0 结束，结果见上表。
- 使用 `node --input-type=module -e` 对 5181、5182 发起带 1 秒超时的本地 fetch，断言两端口均不可达；输出 `PASS preview 端口已释放 5181` 和 `PASS preview 端口已释放 5182`，确认进程清理。

未运行 git、npm install、npm publish、adb 或手机命令，未抓取外部资源。
