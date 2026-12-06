# 用 AI 客户端读写生活 OS（MCP）

`server/mcp.mjs` 是一个零依赖的本地 [MCP](https://modelcontextprotocol.io) 服务器：AI 客户端（Claude Desktop、Cursor、Pi 等）通过 stdio 调用它，直接读写**服务器快照**，从而查看你的任务、账本、习惯、记录，并代为新增。

## 先理解同步模型

```
AI 客户端 ──stdio JSON-RPC──> server/mcp.mjs ──┐
                                              ├─> server/data/state.json（+history/ 最近 10 份）
浏览器 App ──HTTP + Bearer 令牌──> server/index.mjs ──┘
```

- **不是实时同步**：浏览器里的数据在 `localStorage`，AI 看不到；服务器快照是唯一的交换点。
- AI 改动后要看到：在 App 里「设置与备份 → **从服务器恢复**」。
- 你在 App 里改动后要让 AI 看到：「设置与备份 → **上传到服务器**」。
- 两边各自动作时可能互相覆盖，**同一时间只让一边写**最稳。

## 启动

```bash
cd C:/Users/chuan/projects/life-os
npm run mcp                       # 等同于 node server/mcp.mjs
node server/mcp.mjs --data-dir D:/life-os-data
node server/mcp.mjs --read-only   # 只读：拒绝任何写入
```

数据目录解析顺序：`--data-dir` > `LIFE_OS_DATA_DIR` > `server/data`。它和 HTTP 服务端用的是同一个目录，配置一次即可。

## 客户端配置

通用 JSON（Claude Desktop 的 `claude_desktop_config.json`、Cursor、其他 MCP 客户端都用这个格式）：

```json
{
  "mcpServers": {
    "life-os": {
      "command": "node",
      "args": ["C:/Users/chuan/projects/life-os/server/mcp.mjs"],
      "env": {
        "LIFE_OS_DATA_DIR": "C:/Users/chuan/projects/life-os/server/data"
      }
    }
  }
}
```

Pi：

```bash
pi mcp add life-os -- node C:/Users/chuan/projects/life-os/server/mcp.mjs
pi mcp list
```

相对路径会按客户端的工作目录解析，建议写绝对路径。Windows 路径用正斜杠或转义反斜杠。

## 工具

只读：

| 工具                       | 作用                                                               |
| -------------------------- | ------------------------------------------------------------------ |
| `overview`                 | 稳定资产、总资产、日均成本、自由天数、本月支出、各类数量、习惯连击 |
| `list_tasks`               | 按 `status`（open/done/all）与 `area` 过滤任务                     |
| `list_habits`              | 习惯与连击、最近 7 天打卡                                          |
| `list_expenses`            | 按月份（`YYYY-MM`）列出支出与合计                                  |
| `list_notes` / `read_note` | 搜索记录标题正文 / 读取完整正文                                    |
| `list_snapshots`           | 服务器保留的历史快照                                               |
| `read_state`               | 完整状态 JSON（数据大时优先用上面几个）                            |

写入：

| 工具                                         | 作用                                    |
| -------------------------------------------- | --------------------------------------- |
| `add_task` / `set_task_done` / `delete_task` | 任务增、完成/撤销、删除                 |
| `add_expense`                                | 记一笔支出，`days` 控制大件成本分摊天数 |
| `add_note`                                   | 新增随手记录（纯文本）                  |
| `check_habit`                                | 按名称或 id 打卡 / 取消打卡             |
| `update_settings`                            | 改称呼、月度预算                        |
| `restore_snapshot`                           | 把某份历史快照恢复为当前状态            |

写入成功会返回 `savedAt` 和一句提示，告诉你需要回 App 里「从服务器恢复」。服务器上还没有快照时，第一次写入会用一份空白状态开始，返回值里 `createdFromEmpty: true`。

## 安全与限制

- MCP 走标准输入输出，**不监听端口、不需要令牌**；能启动它的进程本来就能读写你的用户目录。令牌只用于 HTTP 接口。
- 快照是**明文 JSON**，历史保留最近 10 份。删除类工具造成的改动可以从历史快照恢复，但不保证一定能找回最新的那一版。
- 写入串行化在存储层（`server/store.mjs`），同一进程内不会写坏文件；但「读 → 改 → 写」之间不是事务，若同一时刻 HTTP 也在上传，可能以最后一次写入为准。
- 服务端限流、令牌、Funnel 暴露规则见 [自建服务器与公网访问](server-hosting.md)；MCP 不经过这些路径。
- 输入有校验：标题长度、金额范围、日期必须真实存在（`2024-02-31` 会被拒绝）、分摊天数 1–36500。校验失败返回 `isError`，不会写盘。

## 已验证 / 未验证

已验证：

- `node --test tests/mcp.test.mjs` 共 13 项：握手、`ping`、`tools/list`（16 个工具）、空库写入、任务增删改查、9 类非法输入拒绝、支出与 `finance()` 口径一致、习惯打卡与连击、记录搜索、历史快照列出与恢复、拒绝 `../../config.json` 这类路径穿越、只读模式拦截、5 条并发写入不丢、与 HTTP 共用同一份快照、损坏 `state.json` 不崩溃。
- 用 Pi 的 MCP 客户端实际连接：`pi mcp list` 显示 `connected, 16 tools`，工具名与描述正常枚举。

未验证：

- Claude Desktop、Cursor 等其他客户端的实际使用（配置格式是通用 MCP 标准，但没有在那些客户端里跑过）。
- 交互式客户端里让模型真正调用工具（本机 CLI 无头模式没有把 MCP 工具暴露给模型，因此只验证到连接与枚举）。
- 多客户端并发写、超大状态（>1 万个任务）的响应耗时。
