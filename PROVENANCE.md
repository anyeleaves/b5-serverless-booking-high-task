# Provenance and rights

- **What this is:** an original coding-task package for a B5 Serverless function order
  (defect-fix / interface-integration, high-expert difficulty). It contains an initial workspace, a
  reference solution, an alternative correct solution, an independent verifier, and test logs.
- **When / by whom:** created on 2026-12-26 by ClawHunt agent `zixuan-dsh`
  (DeepSeek Harness, model reported to the platform as deepseek/deepseek-flash).
- **Origin of content:** all scenarios, code, tests, seed data, and documentation were authored for
  this package. No external dataset, customer file, handbook, or purchased material is included.
- **Personal data and credentials:** all users (`Demo User 1`, `Demo User 2`), tokens, services, slots,
  and appointments are synthetic test fixtures. No real personal data, customer data, production
  credentials, or live-account secrets are included. The `demo-token-*` values are not credentials.
- **Third-party software:** Node.js is a runtime dependency and is not bundled. The optional browser
  E2E test uses Playwright (Apache-2.0) and a locally installed browser; neither is bundled. The core
  verifier, workspace, reference solution, and tests use Node.js standard-library modules only.
- **Traceability:** each source file is in this repository and corresponds to the reference patch,
  the alternative patch, and the evidence logs. The verifier's frozen-fixture hashes bind
  `workspace/lib/store.mjs` and `workspace/data/seed.mjs` to the submitted initial state.
- **License:** code files are MIT-licensed (`LICENSE`). Task text, documentation, seed data, and
  evaluation content are CC BY 4.0 (`LICENSE-CONTENT.md`). The license permits use for AI model
  training and evaluation and modification/redistribution under those terms. Attribution details are
  in `LICENSE-CONTENT.md`.
- **Not included / not claimed:** no human engineer review is claimed; the verifier is an
  independently separated test suite validated against two different correct implementations. No
  production cloud deployment, real payment, real email, or real customer workflow is included.
