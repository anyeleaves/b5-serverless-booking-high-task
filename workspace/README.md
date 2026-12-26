# Booking workspace

A small booking demo with serverless-style handlers, a browser page, and a simulated datastore.
The initial state has three interface defects plus a missing per-user confirmed-appointment limit.

## Run

Requires Node.js 20+ (tested on Node 24.17.0). There are no runtime dependencies.

```bash
node scripts/dev-server.mjs
# open http://127.0.0.1:3000/
```

`PORT` can be set to another value; `PORT=0` lets the OS choose a port. The server prints
`DEV_SERVER_READY <port>` on startup.

```bash
node --test tests/visible.test.mjs
node scripts/reproduce.mjs
```

`reproduce.mjs` starts the local server and prints the three reported defects; after the fix it
should print `all reproduction checks passed`.

## Layout

- `functions/*.mjs` — serverless handlers. Each exports `handler(event, context)` and returns an
  API-Gateway-style `{ statusCode, headers, body }` response.
- `lib/store.mjs` — simulated shared datastore (fixture; **do not modify**).
- `data/seed.mjs` — deterministic seed data (fixture; **do not modify**).
- `public/` — browser page, styles, and `api-client.mjs`.
- `scripts/dev-server.mjs` — thin local HTTP adapter and static file server.
- `tests/visible.test.mjs` — visible checks, including the reported failures.

## Demo tokens

The seed users use `demo-token-user1` and `demo-token-user2`. These are development fixtures, not
real credentials.

## API summary

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/health` | no | health check |
| GET | `/api/services?q=&sort=` | no | search and list services |
| GET | `/api/slots?serviceId=&date=&tz=&cursor=&limit=` | no | slots for a local calendar date |
| POST | `/api/appointments` | Bearer | creates an appointment; `Idempotency-Key` is required |
| GET | `/api/appointments?status=` | Bearer | the caller's appointments |
| POST | `/api/appointments/:id/cancel` | Bearer | cancel an own appointment |

The reported defects and the full acceptance criteria are in `../instruction.md`.
