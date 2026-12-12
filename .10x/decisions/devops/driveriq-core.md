# DevOps · index
- [DISCOVERED] Vercel project "driver-iq" (team john-67a0), auto-deploys from GitHub branch claude/great-lamport-w7y0t8 (the repo's default branch). Last known deploy: success.
- [DISCOVERED] vercel.json crons are daily (Hobby). Pro schedule kept in docs/vercel.pro.json. No CI pipeline (tests run locally only). No preview DB per PR.
Features: driveriq-core

## 2026-12-12
GitHub Actions CI added (.github/workflows/ci.yml): tsc, tests with postgres:17 service, build.
