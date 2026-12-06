# 自建服务器与公网访问（Tailscale Funnel）

本项目的 Web 版本身是纯静态应用，个人记录只存在浏览器 `localStorage`。可选的 `server/` 目录提供一个零依赖 Node 服务，用来：

1. 在自定义域名或子路径下托管 Web 构建；
2. 用访问令牌把一份快照手动备份到自己的机器，并在另一台设备上取回。

它不是云同步：没有账号、没有后台定时上传、没有多用户，也不会替你加密。

## 安全模型

- 服务只监听 `127.0.0.1`，公网暴露完全交给 Tailscale Funnel（或你自己的反向代理）。不要在公网直接监听。
- 首次启动生成 `server/config.json`（权限 `0600`），内含随机 32 位十六进制令牌。该文件已被 `.gitignore` 排除，**不要提交**。
- 快照接口全部要求 `Authorization: Bearer <token>`，比较时使用 `timingSafeEqual`；缺失或错误令牌返回 401。
- 上传内容会用与导入相同的 `validateState` 校验，失败返回 422 且**保留上一份快照**；写入为原子替换，轮换保存最近 10 份历史到 `server/data/history/`。
- 单次快照上限 20 MB；按来源 IP 限流每分钟 60 次请求。经 Funnel 代理时所有请求来源都是本机，因此限流实际等于**全局限流**，不要把它当作防暴力破解手段。
- 静态响应带 CSP、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`；拒绝点文件与路径穿越。
- 公网可下载到应用外壳（HTML/JS/CSS）是正常且必要的，**快照数据不在其中**。
- 令牌保存在浏览器 `localStorage` 的 `life-os:server` 键下，不写入导出的 JSON 备份。共用一个浏览器配置文件的他人可以使用它。
- 快照**未加密**：服务器管理员（也就是你）能读到明文；若服务器被入侵，记录会泄露。需要更强保护请自行在磁盘层加密。

## 启动

```bash
npm ci
npm run build:web   # 生成 dist-web/，base 取 server/config.json 的 basePath
npm run serve       # 仅监听 127.0.0.1:4180
```

首次运行 `npm run serve` 会在 `server/config.json` 生成配置并打印地址与令牌片段。可用环境变量覆盖：

| 变量               | 作用                               |
| ------------------ | ---------------------------------- |
| `LIFE_OS_PORT`     | 监听端口，默认 `4180`              |
| `LIFE_OS_CONFIG`   | 配置文件路径，便于测试隔离         |
| `LIFE_OS_DATA_DIR` | 快照与历史目录，默认 `server/data` |

浏览器打开 `http://127.0.0.1:4180/life-os/`。配置文件里的 `publicUrl` 会被 `build:web` 注入，作为「服务器快照」里的默认地址；改了地址或子路径后需要重新 `npm run build:web`。

## 用 Tailscale Funnel 暴露

前提：已登录 Tailscale，且该 tailnet 已启用 Funnel（`https://login.tailscale.com/admin/dns` 中开启 HTTPS 与 Funnel 功能）。

```bash
tailscale funnel --bg --https=10000 --set-path=/life-os http://127.0.0.1:4180
tailscale funnel status
```

- `--set-path=/life-os` 会挂在 `https://<主机>.<tailnet>.ts.net:10000/life-os` 下，与已有的根路径服务共存，不会覆盖。
- 代理时 Tailscale **会剥掉挂载前缀**，再转发给本地服务；本项目服务端同时接受带前缀和不带前缀的路径，所以直连和经 Funnel 都能用。
- 关闭挂载：`tailscale funnel --https=10000 --set-path=/life-os off`；整体关闭：`tailscale funnel --https=10000 off`。
- 只有在 tailnet 内访问时才使用 `tailscale serve`，它不对外网开放。
- 想用同一个端口的不同子路径托管多个应用时，逐个 `--set-path` 添加即可。

改完挂载后，把 `server/config.json` 的 `publicUrl` 改成实际公网地址（含末尾斜杠），再 `npm run build:web` 并刷新页面。

## 接口

| 方法与路径                    | 鉴权 | 说明                                          |
| ----------------------------- | ---- | --------------------------------------------- |
| `GET <basePath>api/health`    | 否   | `{ ok, app, saves }`，只说明是否已有快照      |
| `GET <basePath>api/snapshot`  | 是   | 返回整份快照 JSON                             |
| `PUT <basePath>api/snapshot`  | 是   | 校验后原子写入，返回 `{ ok, savedAt, bytes }` |
| `GET <basePath>api/snapshots` | 是   | 历史快照列表（仅文件名与写入时间）            |

请求体是应用导出的同一种信封：`{ app: 'life-os', exportedAt, data }`。

## 已验证与未验证

已在本机与一次真实 Funnel 公网地址上验证：

- 子路径静态资源、SPA 回退、gzip、安全响应头、点文件与路径穿越被拒绝；
- 健康检查公开、快照接口无令牌 401、错误令牌 401；
- 快照写入→取回→通过客户端校验，非法快照返回 422 且旧快照保留，覆盖时轮换历史；
- 浏览器内：SW 注册在 `/life-os/` 作用域、离线重载、上传/恢复快照与导入前快照保留。

未验证：

- 除本机外的其他操作系统、Node 版本或反向代理（Nginx/Caddy/Cloudflare）配置；
- 多用户、并发写入合并、快照加密、备份到对象存储；
- 长时间运行下的内存与磁盘增长、令牌轮换；
- 公网带宽与大文件（接近 20 MB）表现。

## 关闭与清理

```bash
tailscale funnel --https=10000 --set-path=/life-os off
```

删除 `server/data/` 会不可恢复地清除服务器快照与历史；如果它是你唯一的备份，先导出到本地再删除。
