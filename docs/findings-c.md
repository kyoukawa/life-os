# Agent C：服务端安全与鲁棒性测试发现

> 状态：C-01 ~ C-06 已在主控 Agent 修复并回归，`tests/server-hardening.test.mjs` 全部为强制断言，19 项通过、0 跳过；C-07（Funnel 后全局限流）保留为设计取舍，见 `docs/product-test-report.md` §3.2。

仅新增 `tests/server-hardening.test.mjs` 和本文；未修改产品代码、原有测试或依赖。

## 运行与隔离

```sh
node --test tests/server-hardening.test.mjs
```

在仓库根目录运行。使用已存在的 `dist-web/index.html`，因此本次没有运行构建命令。测试为每个顶层用例创建独立系统临时目录、虚构令牌、配置与数据目录，通过 `LIFE_OS_CONFIG` / `LIFE_OS_DATA_DIR` 启动子进程；随机选择 4300–4400 端口，遇到 `EADDRINUSE` 重试。清理钩子等待子进程退出后删除临时目录。无网络外部资源、浏览器或真实用户数据。

限流测试真实等待 61 秒，不修改时钟或服务端代码。大包测试只声明 `Content-Length: 20000001`，不发送 20 MB 数据；800 ms 后主动销毁请求，验证服务仍健康。

下面每项的 `node --test` 命令都是可独立运行、自动建立及清理隔离服务的最小复现。辅助 fetch/curl 片段展示原始请求：`base` 代表该临时服务的 `http://127.0.0.1:<随机端口>/life-os`，`token` 是同一临时配置中的虚构令牌，**不要指向真实数据服务**。写入例子中的 `data` 可用 `import { createState } from './src/model.mjs'; const data = createState(); data.settings.name = '测试任务-A';` 生成。

## C-01：令牌前置空白被接受（低；严格契约差异）

```sh
node --test --test-name-pattern="令牌前后空白" tests/server-hardening.test.mjs
```

最小请求（先写入一份有效快照）：

```js
await fetch(`${base}/api/snapshot`, {
  method: 'PUT',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ data }),
});
const r = await fetch(`${base}/api/snapshot`, {
  headers: { Authorization: `Bearer  ${token}` }, // 两个空格
});
console.log(r.status); // 200
```

- 期望：依照本任务的严格输入契约，前置空白令牌返回 401，且不回显令牌。
- 实际：`header.slice(7).trim()` 接受前置空格、制表符；有快照时返回 200。无效令牌、Basic、空 Bearer、8000 字符令牌均为 401，没有发现完整令牌回显。
- 边界：额外空格可属于 Bearer scheme 的兼容语法；尾部 HTTP OWS 通常会在协议解析阶段被移除。因此这不是已证明的鉴权绕过，不应把尾部空白接受单独视为安全漏洞。
- 测试：断言当前行为；严格 401 断言带“已知缺陷（见 docs/findings-c.md）”注释并跳过。

## C-02：已存在的 snapshot 资源错误方法返回 404（低）

```sh
node --test --test-name-pattern="方法限制" tests/server-hardening.test.mjs
```

```js
for (const method of ['POST', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS']) {
  const r = await fetch(`${base}/api/snapshot`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
  });
  console.log(method, r.status, r.headers.get('allow'));
}
```

- 期望：已存在的资源不支持该方法时返回 405，并提供 `Allow: GET, PUT`；OPTIONS 也可显式实现，HEAD 可显式支持或规范拒绝。
- 实际：五种方法均返回 404，均无 Allow；非 HEAD 请求体为 `{"error":"未知接口"}`，HEAD 无 body。测试预先成功 PUT，排除了“尚无快照”的干扰。
- 影响：错误分类不准确、调用方难以发现可用方法；未发现越权写入。
- 测试：如实断言 404；405/Allow 期望单独跳过。

## C-03：不预检超限 Content-Length（中）

```sh
node --test --test-name-pattern="假大包" tests/server-hardening.test.mjs
```

对应的原始 HTTP 请求可用 curl 表达（`BASE` / `TOKEN` 为临时实例的值）：

```sh
curl --http1.1 --max-time 1 -i -X PUT "$BASE/api/snapshot" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Content-Length: 20000001" --data-binary ''
```

- 期望：从声明长度立即判断超过 `MAX_BODY = 20_000_000`，快速返回 413；无需等待实际内容。
- 实际：800 ms 内无 HTTP 响应；客户端主动断开。curl 版本对应超时退出，而非收到 413。服务仍能响应健康检查。
- 原因：`readBody()` 仅累计已收到的 data chunk，未检查请求头长度；未发数据时不会进入超限分支。
- 影响：明知声明超限的请求仍占用连接，扩大慢请求资源占用面。未进行高连接数压测，也不声称其会永久挂起（Node 默认请求超时最终可能处理）。
- 测试：800 ms 有界观察后立即销毁连接，不发送大数据；立即 413 的断言跳过。

## C-04：畸形 URL 百分号编码返回 500（低）

```sh
node --test --test-name-pattern="畸形百分号" tests/server-hardening.test.mjs
```

```js
const r = await fetch(`${base}/%ZZ`);
console.log(r.status, await r.text());
// 500 {"error":"服务器内部错误"}
```

- 期望：客户端构造的非法 URI 编码返回 400（或明确 404），而不是服务器错误。
- 实际：`%`、`%ZZ`、不完整 UTF-8 `%E0%A4` 均为 500。`decodeURIComponent()` 的 URIError 被静态层通用 catch 映射为 500。
- 影响：错误状态与日志噪声；没有观察到进程崩溃或响应泄露路径、堆栈、令牌，后续正常页面仍为 200。
- 测试：验证当前 500 及通用错误体；期望 400 的断言跳过。

## C-05：并发 PUT 的临时文件名发生竞争（高；可靠性）

```sh
node --test --test-name-pattern="20 个 PUT" tests/server-hardening.test.mjs
```

```js
const values = Array.from({ length: 20 }, (_, i) => {
  const next = createState();
  next.settings.name = `测试任务-并发-${i}`;
  return next;
});
const responses = await Promise.all(
  values.map((data) =>
    fetch(`${base}/api/snapshot`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ data }),
    }),
  ),
);
console.log(responses.map((r) => r.status));
```

- 期望：20 个有效请求均完成或被明确的并发冲突策略拒绝；不会因内部临时文件竞争返回 500；最终文件是其中一份完整 JSON 快照。
- 实际：首轮 20 次请求中 **7 次 200、13 次 500**；最终完整重跑为 **6 次 200、14 次 500**。成功/失败数量受调度影响，不固化数量断言。两轮最终磁盘文件与 API 返回均能 JSON.parse、通过 validateState，且完整匹配某一份输入。
- 原因：`writeAtomic()` 临时文件名为 `state.json.<pid>.<Date.now()>.tmp`，同一毫秒的请求共用文件；一次 rename 后，另一请求可能找不到临时路径。`rotateHistory()` 也没有并发串行化。原因由实现与现象共同推断，不依赖精确错误文本。
- 影响：正常同时同步出现内部错误，无法保证并发保存可靠性。此轮**未观察到最终文件损坏**，不将潜在损坏表述为已复现事实。
- 测试：20 个 PUT 并发，接受观察到的 200/500，仍强制要求至少一个成功、磁盘 JSON 有效、数据来自完整输入之一、API 与磁盘完全一致；只有“20 个请求全成功”断言作为已知缺陷跳过。

## C-06：SPA 路由末尾斜杠导致不一致的 404（低）

```sh
node --test --test-name-pattern="末尾斜杠" tests/server-hardening.test.mjs
```

```js
for (const suffix of ['/tasks', '/tasks/']) {
  console.log(suffix, (await fetch(base + suffix)).status);
}
// /tasks 200
// /tasks/ 404
```

- 期望：与已实现的未知页面 SPA 外壳回退保持一致，目录式页面路径也回退外壳，或显式重定向到无斜杠路径。
- 实际：`tasks/` 被拼为 `tasks/index.html`，不存在后因扩展名走 404；无斜杠路径则回退外壳 200。JS 资源追加斜杠返回 404 是合理行为，不列为缺陷。
- 影响：带末尾斜杠的深链接不能进入应用外壳，不涉及文件泄露。
- 测试：如实断言两种当前响应；目录式 SPA 回退的期望断言跳过。

## 其他已验证行为

- 第 1–60 次 API 请求为 200，第 61 次为 429，真实等待窗口后恢复 200；每用例独立子进程避免共享限流计数。
- 无 Content-Type 的有效 JSON 当前可写入；未发现由此导致的鉴权绕过，作为当前兼容行为覆盖。
- gzip 请求体当前不解压，返回 400 而非 415；不视为必须支持 gzip 的缺陷，旧快照保持不变。
- HTTP chunked JSON 能完整重组；非法 JSON 返回 400，旧文件不变。
- 顺序写入 12 次保留最近 10 份历史，验证文件内容而不只是数量；私有当前/历史文件静态路径均为 404。
- 用文件占据 `history` 目录路径注入跨平台可复现的文件系统失败，PUT 返回通用 500，旧文件字节完全保留、仍可读。该用例验证写入流程的失败保护，不声称覆盖磁盘耗尽等所有底层故障。
- 编码穿越（含反斜杠、双重编码）与点文件路径均 404；未发现私有内容泄露。
- 资源大小写遵循 Windows 文件系统语义，URL 挂载前缀区分大小写；不强行把文件系统差异当成缺陷。
- HTML/JS 的查询串不改变内容或缓存策略；HEAD 在普通与 gzip 协商时均无 body。
- HTML/JS 均有 CSP、nosniff、X-Frame-Options、Referrer-Policy；未发现 Server/X-Powered-By 头。

## 计数说明

最终完整运行 `node --test tests/server-hardening.test.mjs`：19 个顶层场景，加 6 个已知缺陷期望子用例，共 25 个 node:test 用例；**19 通过、6 显式跳过、0 失败、0 取消**，耗时约 64 秒。完整命令实际执行两次（首轮尚未加入 C-06 跳过子用例，为 24 用例）。跳过仅作用于不满足的理想契约；对应当前行为和安全底线仍执行断言。
