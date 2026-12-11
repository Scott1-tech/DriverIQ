# DriverIQ

Driver safety and performance for PTG, OSY, CFT, RMR and G1.

## Run
```
npm install
npm run dev     # http://localhost:3000
npm test        # fairness rules, pattern guards, matching, company isolation
```

## Deploy on Vercel
Import the repo in Vercel (framework: Next.js, no settings needed). It runs on sample data until source keys are added as environment variables (`SAMSARA_API_TOKEN`, `DATATRUCK_API_KEY`, `FMCSA_WEBKEY`, `SAMBASAFETY_CLIENT_ID`, `GOOGLE_SERVICE_ACCOUNT`).

## Layout
- `src/domain` – pure scoring engine, pattern engine, matching, access rules (no IO; all tested)
- `src/data` – deterministic sample data (150 drivers, 12 months) and read models
- `src/app` – screens: Overview, Alerts, Drivers, Driver profile, Truck, Review queue, Add driver, Connections, Settings, proof pages

## Status
Done: engines with all 10 fairness rules and pattern precision guards, all screens on sample data, versioned settings that re-score every driver, audit history, role/company scoping.
Not yet: Supabase persistence + RLS, real connectors, notifications (email/SMS/push). Demo state (settings, decisions, notes) is kept in a per-browser cookie.
