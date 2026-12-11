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
- `src/app` – screens: Overview, Alerts, Patterns, Drivers, Codes, Driver profile, Inspection detail, Accident review, Truck, Review queue, Add driver, Connections, Settings

## Modes
- **Demo**: Supabase not set up → sample data, role picker on the Settings page.
- **Live**: Supabase variables set → sign-in required, data from the database, scheduled syncs, matching and alerts. See `docs/integrations.md`.

## Status
Done: engines with all 10 fairness rules and pattern precision guards, all screens on sample data, versioned settings that re-score every driver, audit history, role/company scoping.
Also built: Supabase schema with row-level security and audit log, sign-in, connectors (FMCSA, DataTruck, SambaSafety, Samsara + webhook), matching job, alert routing (SMS/email, 24 h escalation, 07:00 digest, delivery log).
Not yet: Web Push to phones, claims-sheet connector, document upload storage, monthly FMCSA Portal SMS upload, the PTG pilot.
