# DriverIQ integrations: how they work and how to turn them on

## 1. How every connection works

All connections only **read** data. Every source goes through the same steps:

```
fetch → store raw (unchanged) → normalize (checked; bad rows set aside) → match to driver/truck → verify → score + patterns
```

- **Code:** each source is one file in `src/connectors/` and follows one interface (`types.ts`): `pull`, `normalize`, `health`.
- **Tests:** `normalize` is a pure function, tested with saved sample payloads in `connectors.test.ts`.
- **Retries:** `http.ts` retries 429 and 5xx errors with back-off and respects `Retry-After`.
- **Schedule:** `vercel.json` runs `/api/sync/<source>`. Vercel signs each call with `CRON_SECRET`.
- **Status:** the Connections page calls `health()` live, so each source turns green once its keys are set.
- **No proof, no points:** a record that isn't matched to a driver never touches a score.

**Saving data:** once Supabase is set up (section 8), each sync saves raw records exactly as received, sets aside records that fail checks, and saves events marked as *unmatched*. If a record arrives twice unchanged, it is saved once. Without Supabase, the sync is a dry run that only reports counts.

## 2. Where secrets go

Secrets are never put in code or chat. Add them in **Vercel → Project → Settings → Environment Variables**, then redeploy.

| Variable | Source | Secret? |
|---|---|---|
| `CRON_SECRET` | any long random string you make | yes |
| `FMCSA_WEBKEY` | FMCSA QCMobile | yes |
| `SOCRATA_APP_TOKEN` | data.transportation.gov (optional, raises the request limit) | yes |
| `FMCSA_VIOLATIONS_DATASET` | dataset id from data.transportation.gov | no |
| `DATATRUCK_API_TOKEN` | DataTruck | yes |
| `DATATRUCK_BASE_URL` | DataTruck support | no |
| `DATATRUCK_AUTH_SCHEME` | DataTruck support: `Bearer`, `Token` or `header:X-Api-Key` | no |
| `SAMBASAFETY_CLIENT_ID`, `SAMBASAFETY_CLIENT_SECRET`, `SAMBASAFETY_API_KEY` | SambaSafety | yes |
| `SAMBASAFETY_BASE_URL` | SambaSafety (sandbox or production) | no |

## 3. FMCSA / CSA

The DOT and MC numbers for all five carriers are already in `src/domain/companies.ts`.

**To turn it on:**

1. Get a free **QCMobile web key**:
   - Go to https://mobile.fmcsa.dot.gov/QCDevsite/ and click "Login" (it uses Login.gov).
   - Open "My WebKeys" → "Get a new WebKey".
   - Put the key in `FMCSA_WEBKEY`.
2. Redeploy. The CSA panel then shows **● Live** with each company's DOT number.

**What QCMobile gives you:** carrier details, out-of-service rates, and BASICs.

**Important:** since the FAST Act, FMCSA hides **property carriers' BASIC percentiles** from public tools. QCMobile may return "Not Public" for some BASICs, and the app shows those as "No data". There are two ways to get the real percentiles:
- (a) Each company logs into the **FMCSA Portal** (portal.fmcsa.dot.gov) and downloads the SMS results each month. I can add a CSV upload for that file.
- (b) Have someone with Portal access for each carrier share the monthly export.

**Inspections and violations:** these come from the public data on data.transportation.gov ("Motor Carrier Inspections" and "Inspection Violations" datasets).
- Open each dataset → **API** → copy its id (it looks like `abcd-1234`) into `FMCSA_VIOLATIONS_DATASET`.
- These rows list VIN and plate but **no driver names**. Drivers are matched by truck and time (Samsara assignments) or by the report number entered when someone uploads an inspection report. Until a match is confirmed, the record waits in the Review queue.

## 4. DataTruck

You already have a token. Two steps remain:

1. Ask DataTruck support. DataTruck has no public API docs, so these answers have to come from them:
   - the **base URL** for the "premier" account, for example `https://premier.datatruck.io/api/...`
   - the **auth header format**
   - the endpoints for **drivers, trucks, loads** (with appointment and actual times, and refusals), **home time**, and **webhooks**
   - whether the token is **read-only**. Ask for a read-only token if it isn't.
   - whether **one token covers all 5 companies**, or you need one per company
2. Set `DATATRUCK_API_TOKEN`, `DATATRUCK_BASE_URL` and `DATATRUCK_AUTH_SCHEME` in Vercel. If their paths differ, I only need to change `DATATRUCK_PATHS` in `datatruck.ts`.

**Fallback:** DataTruck's scheduled CSV export works too. Send me one sample file of each export and I'll map it.

## 5. SambaSafety

**DOT and MC numbers are not enough.** SambaSafety only gives API access to paying customer accounts, with OAuth client credentials. Steps:

1. Contact your SambaSafety account manager, or sales if you're not a customer yet. Ask for **API access with read-only scopes** for these: People/Drivers, Licenses, Monitoring (enrollment and activity), MVR orders and reports.
2. They give you a **client id + client secret** (and possibly an API key), plus a **sandbox** URL first and a **production** URL later.
3. Ask them for a **callback/webhook subscription** for license activity, pointed at a URL I'll provide.
4. Make sure drivers are **enrolled in monitoring** under each company's account, so MVR alerts flow.
5. Put the values in the `SAMBASAFETY_*` variables.

How the app treats MVR records:
- Each one arrives with `mvrVerified=false`. It only counts after a person verifies it (point rules table).
- A major violation or a suspension raises an ACT NOW alert.

## 6. Still to come

These follow the same pattern:
- **Samsara:** an API token with read scopes for Safety Events & Scores, Assignments, IFTA, and Camera Media.
- **Claims sheet:** a Google service account email that has been given read access to the insurance sheet.
- **Documents:** upload inside DriverIQ.

## 7. Vercel plan

The 30-minute and hourly schedules need **Vercel Pro**, because Hobby runs scheduled jobs once a day at most. The web app itself runs on any plan.

## 8. Database (Supabase)

1. Create a project at supabase.com (Pro plan, so point-in-time recovery is available).
2. Open **SQL Editor**, paste `supabase/migrations/20261211000000_init.sql` and run it. Or, with the Supabase command-line tool: `supabase link` and then `supabase db push`.
3. Copy these from Project Settings → API into Vercel:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`: secret, used by the server only
4. Redeploy. The sync routes then save to `raw_records`, `events`, `connections` (cursors) and `sync_runs`.

**Security built into the schema:**
- Every table has `company_id`, and row-level security only shows a user their own companies (`app_company_ids()`).
- Decisions are limited by role: fault decisions by admin and safety manager, late-load causes also by dispatcher.
- `audit_log` is written by triggers and can never be edited or deleted.
- CDL numbers are stored encrypted.

Once `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are set, the app requires sign-in. Every screen then reads from the database instead of sample data, and the row-level security described above applies to each user.

## 9. Sign-in and users
1. In Supabase, go to Authentication → Users → **Invite user** and enter each person's email.
2. Give each person their companies and role. In the SQL Editor run:
   `insert into memberships (user_id, company_id, role) select id, 'PTG', 'safety_manager' from auth.users where email = 'name@company.com';`
   Run it once per company the person should see.
3. Insert the starting rules, once:
   `insert into rule_versions (version, ruleset) values (1, '<paste DEFAULT_RULESET as JSON>');`
   Or skip this step: until you do, the app uses the built-in defaults.

## 10. What runs automatically (vercel.json)
| Every | Job |
|---|---|
| 10 min | Samsara safety events |
| 15 min | DataTruck loads |
| 15 min | Matching: match ≥0.95 is verified, 0.70–0.94 goes to the Review queue |
| 15 min | Alerts: ACT NOW sent by SMS (and email if chosen); escalated to the manager after 24 h with no action |
| hourly | SambaSafety, plus the THIS WEEK email digest at 07:00 in each recipient's time zone |
| daily | FMCSA |

The Samsara webhook goes in Samsara → Settings → Webhooks → add `https://<app>/api/webhooks/samsara`. Copy the secret it shows into `SAMSARA_WEBHOOK_SECRET`.

## 11. Alerts by email and SMS
- **Email (Resend):** create an account, verify your sending domain, then set `RESEND_API_KEY` and `ALERT_FROM_EMAIL`.
- **SMS (Twilio):** buy a number and complete **A2P 10DLC** registration. Carriers block business texts without it, and approval takes about 1–3 weeks. Create a Messaging Service, then set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_MESSAGING_SERVICE_SID`.
- **Who gets what:** one `notification_prefs` row per person, company and urgency. Set the channels, the email and phone to send to, the time zone, and whether the person is the manager who receives escalations.
- **Delivery log:** every send, failure and escalation is recorded in `alert_deliveries`. Each message is sent only once.

The full list of settings is in `.env.example`.
