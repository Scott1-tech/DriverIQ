# SDE · index
- [DISCOVERED] Built (16 commits): all prompt-v5 screens, scoring + pattern engines, connectors (FMCSA open data + QCMobile, DataTruck loads+claims, SambaSafety, Samsara + webhook), matching job, in-app alerts + 24 h escalation, documents, DataQs, FMCSA Portal CSV, Appendix A / crash-type loaders, monthly freeze, backtest, pilot mode, sync health, /setup bootstrap.
- [DISCOVERED] Tech debt: no migration runner; DataTruck paths are guesses until support answers; 21 crash types written from memory; code library has 14 codes until Appendix A is loaded; no tests for server actions (browser-checked only).
Features: driveriq-core

## 2026-12-12
- Design fixes + architecture fixes CA-001/003/004/005 (see ADR-002). 77 tests.
- Deviation: code-library cache kept server-wide in data/library.ts (same for every user) rather than threaded through every call.
