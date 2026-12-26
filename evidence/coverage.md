# Evidence and coverage

## Result matrix

| Check | Initial workspace | Reference patch | Alternative patch | Log |
| --- | --- | --- | --- | --- |
| Visible tests (5) | 2 pass / 3 fail | 5 pass / 0 fail | 5 pass / 0 fail | `visible-*.log` |
| Independent Node verifier (16) | 5 pass / 11 fail | 16 pass / 0 fail | 16 pass / 0 fail | `verifier-*.log` |
| Reproduction script (base three defects) | 3 defects reported | all checks passed | all checks passed | `reproduce-*.log` |
| Browser E2E (date/load-more/retry) | fails at date assertion | pass | pass | `browser-*.log` |

Environment: `environment.txt`. Browser screenshots: `browser-reference.png`, `browser-alt.png`.

## Acceptance-criteria coverage

1. **Complete task package** — `instruction.md`, `workspace/`, `solution/reference.patch` and
   `solution/alt.patch`, `verifier/`; README, license and provenance present. The task is a
   high/expert-level Serverless defect-fix package.
2. **Environment runs independently and reproducibly** — Node.js 20+ (tested 24.17.0); core workspace
   and verifier use only Node standard-library modules; `node --test`, `node scripts/dev-server.mjs`,
   and `node scripts/reproduce.mjs` documented; fixed seed and ephemeral ports; logs show commands and
   exit codes. No cloud account or network dependency in the core.
3. **Verifier independently designed and covers function/regression/interaction** —
   `verifier/api.test.mjs` (HTTP, 8 timezones, validation, pagination, idempotency, concurrency,
   per-user confirmed limit, auth/cancel regression), `verifier/handler.test.mjs` (direct handler
   invocation including the limit), `verifier/client.test.mjs` (query/headers/error handling),
   `verifier/e2e/browser_test.py` (browser interaction).
4. **Incomplete/evasive implementations fail; different correct implementations pass** —
   `frozen-hashes.json` protects `lib/store.mjs` and `data/seed.mjs`; handler-level and browser-level
   checks prevent front-end-only or adapter-only fixes; tests assert public behavior; `reference` and
   `alt` differ in timezone calculation, cursor encoding, mutex, idempotency storage and both pass
   16/16.
5. **Sources and authorization** — `PROVENANCE.md`, `LICENSE`, `LICENSE-CONTENT.md`; all task content
   and data are original; no real customer/personal data or live credentials.

## Individual checks in the 16-test Node suite

`api.test.mjs` (9 tests):

- health endpoint and static page
- services search/sort regression
- local-date filtering for `Asia/Shanghai`, `America/New_York`, `Europe/Berlin`, `Asia/Kolkata`,
  `Pacific/Auckland`, `America/St_Johns`, `Pacific/Chatham`, `UTC`
- validation of date/timezone/limit/service
- complete cursor pagination, invalid and cross-query cursor
- Idempotency-Key missing/replay/reuse/different-key/unauthorized cases
- same-key concurrent booking and different-key racing booking
- auth, user isolation, cancel ownership, idempotent cancel, slot release
- per-user confirmed limit: fill to 4, 409 `BOOKING_LIMIT_REACHED`, cancel releases capacity

`handler.test.mjs` (4 tests):

- direct handler timezone filter
- direct handler cursor pagination
- direct handler Idempotency-Key behavior
- direct handler per-user confirmed limit and cancel release

`client.test.mjs` (3 tests):

- date remains the selected local date; cursor/tz/limit forwarded (child process `TZ=Asia/Shanghai`)
- booking headers include auth and Idempotency-Key
- API error propagation

The initial workspace fails 11 of these 16 tests and fails the browser date assertion; the reference and
alternative patches pass all 16 and the browser E2E. The reproduction script covers the three original
defects; the per-user limit is covered by the 16-test verifier.
