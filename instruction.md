# 预约系统的 Serverless 缺陷修复（接口联调场景，困难/专家）

## 背景

这是一个小型的在线预约应用。后端由若干 Serverless 函数处理器（`functions/*.mjs`）组成，本地用
`scripts/dev-server.mjs` 把它们接到普通 HTTP 上，前端是一个静态页面（`public/`）。当前版本已经可以
启动：服务搜索/排序、登录鉴权、预约列表和取消预约都能工作。

最近收到四轮用户反馈，都指向“页面 + 接口”的联调与并发问题。你需要在不破坏已有功能的前提下把这些问题修好，并完成本单的困难/专家级扩展。

## 用户反馈（原始描述）

> 第一轮：我在上海（Asia/Shanghai）选了 2027-01-05，结果列表里混进了别的日期的时段，而且凌晨的时段
> 少了。换成别的系统时区时，日期也会对不上。

> 第二轮：点“加载更多”没有用，第二页还是第一页的内容；我需要能看到当天的全部时段，而且不能重复。

> 第三轮：网络慢的时候我点了两次“预约”（或者点了“重试”），同一个时段会生成两条预约；只要有一次
> 请求已经成功，重试不应该失败，也不应该再生成一条新的预约。并发请求下同一个时段也只能有一个预约。

> 第四轮：每个用户同一时间最多只能有 4 个 confirmed 预约；到上限后再预约要返回 409
> `BOOKING_LIMIT_REACHED`，取消一个后名额要释放；并发下也不能超限。

## 运行方式

环境：Node.js 20 及以上（已在 v24.17.0 上验证）。**运行时不需要任何第三方依赖，也不需要云账号或外网。**

```bash
# 在 workspace/ 目录下运行
node --test tests/visible.test.mjs     # 当前有 3 个可见失败
node scripts/reproduce.mjs             # 复现三个基础问题（预约上限由独立 verifier 覆盖）；修复后应打印 all reproduction checks passed
node scripts/dev-server.mjs            # 启动本地服务，打开 http://127.0.0.1:3000/
PORT=0 node scripts/dev-server.mjs     # 让系统分配端口；服务会打印 DEV_SERVER_READY <port>
```

示例用户 token：`demo-token-user1`、`demo-token-user2`。这些是测试夹具，不是真实凭据。

## 必须满足的接口契约

### `GET /api/slots`

查询参数：

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `serviceId` | 是 | 已存在的服务 ID |
| `date` | 是 | 合法日历日期 `YYYY-MM-DD`，按 `tz` 解释 |
| `tz` | 是 | 合法的 IANA 时区，例如 `Asia/Shanghai`、`America/New_York` |
| `cursor` | 否 | 上一次响应的 `nextCursor`；不透明字符串 |
| `limit` | 否 | 每页条数，默认 10，必须是 1–50 的整数 |

行为：

- 只返回 `startUtc` 在 `tz` 时区下属于 `date` 这一天的时段。**不能按 UTC 日期过滤**；要支持任意合法
  IANA 时区（包括半小时、45 分钟偏移和 DST）。
- 时段按 `startUtc` 升序、再按 `id` 升序排列。
- 响应：`{ "items": [{ "id", "serviceId", "startUtc", "endUtc", "available" }], "nextCursor": string | null }`。
- 分页必须无重复、无遗漏。`cursor` 必须与生成它时的 `serviceId`、`date`、`tz` 一起使用；拿它去查
  不同的服务/日期/时区要返回 400。
- 非法日期、非法时区、缺失必填参数、非法 `limit`、非法 `cursor`  → `400`；未知服务 → `404`。
- `available` 为 false 表示该时段已有 confirmed 预约。

### `POST /api/appointments`

- 需要 `Authorization: Bearer <token>`（缺失或无效 → `401`）。
- 需要非空的 `Idempotency-Key` 请求头（缺失或空白 → `400`）。
- Body：`{ "slotId": "..." }`。Body 缺失/不是 JSON/不是对象/`slotId` 非法 → `400`；未知时段 → `404`。
- 同一个用户 + 同一个 `Idempotency-Key`：
  - 第一次成功返回 `201` 和 `{ "appointment": {...} }`；
  - 再次请求（包括并发重试）返回 `200` 或 `201`，且必须是同一条预约（相同 `id`），不能新建；
  - 同一个 key 被用于不同的 `slotId` → `409`。
- 同一个时段只能被 confirmed 预约占用一次。不同 key 并发抢同一时段时，恰好一个成功，其余 `409`。
- 同一个 key 的并发请求也只创建一个预约。
- 被取消的预约不再占用时段；取消后该时段应重新变为可用。
- 每个用户同一时间最多 4 个 confirmed 预约；达到上限后新的预约返回 `409`，错误码
  `BOOKING_LIMIT_REACHED`。同 key 重放优先于上限检查（已成功的同 key 请求仍应返回原预约）。
  取消一个 confirmed 预约后名额释放；创建与取消必须位于同一互斥域，并发取消/预约不能超限或误判。

### 已有接口（不能回归）

- `GET /api/health` → `200` `{ "ok": true }`。
- `GET /api/services?q=&sort=`：按名称/描述做不区分大小写的子串搜索；`sort` 支持
  `name_asc`（默认）、`name_desc`、`price_asc`、`price_desc`；非法 `sort` → `400`。
- `GET /api/appointments?status=confirmed|cancelled`：只返回当前用户的预约，按 `startUtc`、`id` 排序；
  非法 `status` → `400`。
- `POST /api/appointments/:id/cancel`：只有预约所属用户可以取消，否则 `403`；不存在 → `404`；
  重复取消是幂等的，返回 `cancelled`。
- 所有错误响应使用 `{ "error": { "code": "...", "message": "..." } }`。

## 前端行为

页面（`public/index.html`、`public/app.mjs`、`public/api-client.mjs`）需要：

- 把用户选中的日期原样发送给 `GET /api/slots`，不要把它转成 UTC 日期；同时发送浏览器时区。
- “加载更多”必须把上一次的 `nextCursor` 作为 `cursor` 发给服务端，并把新一页追加到列表中；列表中不能
  出现重复的 `data-slot-id`。
- 点击预约时生成一个 `Idempotency-Key`，如果网络失败，点击“重试”必须复用**同一个** key；成功后清空，
  下一次预约再生成新 key。
- 保留现有页面 hooks/`data-slot-id`/`data-appointment-id` 以及“查询时段”“加载更多”“重试”“取消”等
  用户流程，以便交互测试能驱动。
- 保持时间按浏览器时区显示；预约成功后刷新时段列表和“我的预约”。

## 工程约束

- `lib/store.mjs` 和 `data/seed.mjs` 是固定夹具，**不要修改它们**；验收会校验其内容哈希。
  可以把模拟数据存储当作外部共享存储：它自带 20ms 延迟，`createAppointment` 的检查与写入之间存在让并发
  请求互相穿插的窗口。
- 业务逻辑必须在 `functions/*.mjs` 的 `handler(event, context)` 中；`scripts/dev-server.mjs` 只是一层
  HTTP → API-Gateway 事件的适配器。验收除了走 HTTP，也会直接调用 `functions/slots.mjs` 和
  `functions/appointments.mjs` 的 `handler`。保持这两个模块路径和导出名不变。
- 保留“启动后打印 `DEV_SERVER_READY <port>`”的行为，保持 `node --test tests/visible.test.mjs` 与
  `node scripts/reproduce.mjs` 可用。
- 不要为了让测试通过而删除/跳过测试、写死固定响应或把答案写进前端。
- 可以新增源文件或测试，但不要新增运行时第三方依赖；客户端测试与浏览器 E2E 使用 Node 标准库和可选的
  Playwright（仅开发期测试用）。
- 不需要实现真实支付、真实邮件、云端部署、数据库迁移或多进程分布式锁；验收在单个本地进程内完成。
- 每个用户的 confirmed 预约上限为 4；取消与创建共用互斥；不允许靠改冻结 seed/store 或放宽验收绕过。

## 交付时检查清单

1. 可见测试全部通过，且 `node scripts/reproduce.mjs` 打印 `all reproduction checks passed`。
2. `/api/slots` 对所有合法 IANA 时区返回正确的本地日期集合，分页无重复/无遗漏。
3. 预约创建具备 `Idempotency-Key` 语义，并发下不超卖、不重复。
4. 服务搜索/排序、鉴权、我的预约、取消与时段释放不回归。
5. 前端日期透传、加载更多去重、重试复用 key 的行为符合上述描述。
6. 每个用户最多 4 个 confirmed 预约，超限返回 409 `BOOKING_LIMIT_REACHED`，取消释放名额，并发一致。
7. 没有修改 `lib/store.mjs`、`data/seed.mjs`；没有引入运行时依赖。

验收方会用一套独立的测试套件（HTTP 黑盒、handler 直接调用、客户端、浏览器 E2E）检查以上内容，并会用
两套不同的正确实现验证测试不是在绑定某一种写法。
