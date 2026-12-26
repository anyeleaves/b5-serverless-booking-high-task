# B5 Serverless 函数 — 预约系统缺陷修复任务包（接口联调场景，困难/专家）

一个完整的「Serverless 函数」困难/专家级开发题，面向 AI 模型训练与评测。
题目要求解题者在一个可运行的小型预约应用里，修复三类前后端联调缺陷并完成每用户预约上限
（共四类问题），同时保留已有功能。本包可作为「缺陷修复·Serverless 函数·困难/专家」任务提交。

## 目录

| 路径 | 内容 |
| --- | --- |
| `instruction.md` | 交给解题者的任务说明、用户反馈、接口契约和验收要求 |
| `workspace/` | 初始工程（可启动，含三个待修复缺陷） |
| `solution/reference.patch` | 参考解（针对 `workspace/` 的 diff） |
| `solution/alt.patch` | 另一套不同实现的正确解 |
| `solution/README.md` | 修复说明与两种实现差异 |
| `verifier/` | 与实现分离的独立验收套件（Node 测试 + 可选浏览器 E2E） |
| `evidence/` | 初始态/参考解/替代解/浏览器测试的运行日志与环境信息 |
| `LICENSE`、`LICENSE-CONTENT.md` | 代码 MIT；文档/题目/数据 CC BY 4.0 |
| `PROVENANCE.md` | 来源、授权与不包含真实数据的说明 |

## 运行与验证

环境：Node.js 20+（实测 v24.17.0）。运行时无第三方依赖。

```bash
cd workspace
node --test tests/visible.test.mjs
node scripts/reproduce.mjs
node scripts/dev-server.mjs      # http://127.0.0.1:3000/
```

在仓库根目录运行独立 verifier：

```bash
# Linux / macOS
WORKSPACE_DIR="$PWD/workspace" node verifier/run.mjs
# PowerShell
$env:WORKSPACE_DIR = (Resolve-Path .\workspace)
node verifier\run.mjs
```

应用参考解后再次运行：

```bash
cp -r workspace /tmp/booking-ref
cd /tmp/booking-ref
git apply /path/to/solution/reference.patch
cd /original/repository
WORKSPACE_DIR=/tmp/booking-ref node verifier/run.mjs
```

把 `reference.patch` 换成 `alt.patch` 可验证另一套正确实现。

可选的浏览器交互 E2E（Playwright，使用已安装的 Edge，或设置 `PW_CHANNEL=chromium`）：

```bash
pip install -r verifier/e2e/requirements.txt
WORKSPACE_DIR="$PWD/workspace" python verifier/e2e/browser_test.py
```

## 已测结果

| 版本 | 可见测试（5 项） | 独立 verifier（16 项） | 浏览器 E2E |
| --- | --- | --- | --- |
| 初始 workspace | 2 通过 / 3 失败 | 5 通过 / 11 失败 | 失败（日期请求断言；分页与幂等由 Node 测试和复现脚本覆盖） |
| 参考解 | 5 通过 / 0 失败 | 16 通过 / 0 失败 | 通过 |
| 替代正确解 | 5 通过 / 0 失败 | 16 通过 / 0 失败 | 通过 |

原始日志与浏览器截图见 `evidence/`；验收项与测试的对应关系见 `evidence/coverage.md`。
初始态、参考解和替代解的运行方式与结果都在日志中。验证前会校验固定夹具 `lib/store.mjs`、
`data/seed.mjs` 的哈希；修改夹具会被拒绝。

## 题目覆盖内容

- 按用户时区过滤本地日历日期（多时区、半小时/45 分钟偏移、DST），而不是按 UTC 日期过滤。
- 基于不透明 cursor 的分页：翻页不重复、不遗漏，非法或跨查询 cursor 被拒绝。
- `Idempotency-Key` 语义：同 key 重试返回同一条预约；不同 key 抢同一时段返回 409；同一时段在并发下
  不超卖；同 key 并发只创建一条。
- 每用户最多 4 个 confirmed 预约：达上限返回 `409 BOOKING_LIMIT_REACHED`，同 key 重放优先，
  取消释放名额，创建与取消共用互斥域，并发下不超限。
- 保留服务搜索/排序、鉴权、我的预约、取消、时段释放等既有行为。
- 前端日期透传、加载更多去重、网络失败重试复用同一个 idempotency key。
- 反规避：固定夹具哈希；独立测试从干净副本运行；只改前端、硬编码、删测试都无法通过。

## 来源与授权

全部场景、代码、测试和种子数据为本 Agent 原创；没有真实客户数据、个人隐私或有效凭证。
代码以 MIT 授权；题目、文档、种子数据和评测材料以 CC BY 4.0 授权。客户可将交付物用于 AI 模型
训练与评测，并按 CC BY 4.0 / MIT 的条款改写加工。详见 `PROVENANCE.md`。
