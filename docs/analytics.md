# DriverIQ: data catalog and metric plan

Status as of 2026-12-11. **Production has no data yet.** Every metric below was checked against the **sample data only** (seed: 2,935 events, 150 drivers, 2025-12-10 → 2026-12-11). Re-run Step 4 (below) on live Supabase data after the first 2 weeks of syncs.

## Entities
| Entity | Table / view | Key columns | Notes |
|---|---|---|---|
| Company | `companies` | id (PTG…G1), dot, mc, verified_* | 5 rows, fixed |
| Driver | `drivers` | id uuid, company_id, cdl_hash, source_ids, hire_date, loads_12m, miles_12m | one person; `employments` tracks moves between MCs |
| Truck | `units` | id, company_id, number, vin, plate | VIN/plate are the only link from FMCSA data |
| Assignment | `driver_unit_assignments` | driver_id, unit_id, starts_at, ends_at, hos_logged_in | from Samsara; drives FMCSA matching |
| Event | `events` (partitioned by occurred_at) | type, code, external_ref, occurred_at, state, driver_id, unit_id, status, attributes jsonb | **the fact table**; every metric reads it |
| Decision | `fault_decisions`, `late_causes`, `disputes`, `accident_reviews` | event_id, decided_by, decided_at | change what an event counts for |
| Score | `score_ledger`, `driver_scores_daily`, `driver_scores_monthly` | driver_id, rule_version, points / total | monthly freeze on the 1st |
| Finding | `pattern_findings`, `finding_events`, `finding_actions` | fingerprint, kind, keys, count, state | |
| Home trip | (DataTruck home time; not stored yet) | driver_id, left, back, request | **table missing**, see gaps |

**Canonical id:** `drivers.id` (uuid). Source ids (`source_ids.samsara`, `.datatruck`) and `cdl_hash` map in. FMCSA rows carry **no driver**: matched by VIN + time → assignments (0.95) or report number (0.95). Below 0.95 the event waits in review and never counts.

**Scoping:** row-level security on `company_id` via `memberships`. Viewer/dispatcher see their companies only. Pilot mode (`rule_versions.ruleset.activeCompanies`) narrows further.

## Lifecycles (state over time)
- **Event:** `unmatched → needs_review → verified` (or `voided`); `match_method`, `match_confidence`.
- **Accident:** fault `pending → preventable | non_preventable` (`accident_reviews.decided_at`). Time-to-decision = decided_at − occurred_at.
- **Late load:** no cause code → cause assigned (`late_causes.decided_at`).
- **Dispute:** `open → won | lost` (`disputes.opened_at/closed_at`).
- **Finding:** `open → acknowledged | snoozed → resolved | dismissed` (`finding_actions.at`).
- **Driver band:** monthly `driver_scores_monthly` → good/watch/act transitions.
- **CSA points:** 3 → 2 → 1 → 0 at 6/12/24 months after the violation.

## Questions per audience
- **Safety manager (daily):** who needs action today? which records are waiting on me? is anything getting worse?
- **Owner/admin (weekly/monthly):** which company is worst on what? are we near a CSA alert line? is the score fair (how many points are frozen or unproven)?
- **Dispatcher:** which late loads need a cause, and who is out too long?

## Metrics, ranked by usefulness
| # | Metric | Question | Audience | Chart | Grain | Source | Screen | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | Open decisions backlog | What's waiting on a person, and how old is it? | Safety mgr | stat + age bars | per queue (match/fault/cause/dispute), age bucket | events.status, attributes.fault/lateCause/dispute, occurred_at | Review queue, Overview | sample-checked · **add age** (not shown yet) |
| 2 | CSA percentile vs alert line | Are we over or near an FMCSA line? | Admin | CSA bar + line marker | company × category | QCMobile `/basics`, `csa_snapshots` | Overview, Companies | **needs external source** (FMCSA key; property-carrier percentiles often "Not Public" → Portal CSV) |
| 3 | Violations per 100 inspections | Which company/state inspects worst? | Admin | bar + fleet line | company / state, 12 mo | events(type in inspection, violation) | Overview scorecard, Patterns | sample-checked (fill 100%); prod needs FMCSA open-data pull |
| 4 | Driver OOS rate | How often is a driver put out of service? | Admin, Safety | stat + national avg | company, 24 mo | violations.attributes.oos / inspections | Overview tile, Companies snapshot | sample-checked; national avg **needs FMCSA key** |
| 5 | Preventable accidents per 1M mi | Are crashes our fault, adjusted for miles? | Admin | table cell, red = worst | company, 12 mo | accidents (fault=preventable) / drivers.miles_12m | Scorecard | **data gap:** ~20 accidents/yr fleet → 2–6 per company, so the rate is noisy; show the count next to it. miles_12m needs Samsara IFTA |
| 6 | Score movers + why | Who dropped this month and because of what? | Safety mgr | ranked list + sparkline | driver, month | driver_scores_monthly + ledger diff | Monthly, Companies | sample-checked; prod needs ≥2 monthly freezes (first useful 2 months after go-live) |
| 7 | On-time % (driver-caused) | Do drivers cause late loads? | Dispatcher, Admin | % vs 95 line, weekly bars | company, week | late loads with lateCause=driver / **all loads** | Overview, Companies | **data gap:** only late loads are stored; denominator is drivers.loads_12m/12 (estimate). Need every load (or counts per week) from DataTruck. 13% of sample lates have no cause |
| 8 | Pattern findings opened / false-alarm rate | Are thresholds noisy? | Admin (pilot) | backtest bars per month | pattern kind, month | runAllPatterns over events; finding_actions.not_useful | Settings → Backtest | sample-checked; false-alarm needs pilot feedback |
| 9 | Home time (days out, not home 60+) | Who has been out too long? | Dispatcher | stats + list | driver, 90 d | DataTruck home time | Overview, profile | **data gap:** no table and no confirmed DataTruck endpoint; sample only |
| 10 | Behaviour per 1,000 mi vs fleet | Is a driver's driving unusual for his miles? | Safety mgr | paired bars, heatmap | driver / company, month | safety_event + miles | Profile, Companies | sample-checked; miles need Samsara IFTA (today: drivers.miles_12m) |
| 11 | Inspection & crash map | Where do we get inspected and cited? | Admin | live map + state tiles | inspection, period | inspections state/county (+GPS) | Companies | **data gap:** GPS 0%, county centroids not loaded → pins sit at state centre |

Cut on purpose (vanity or no decision): total events, total drivers trend, Samsara event raw counts without mileage.

## Step 4 checks to run on live data (copy into the Supabase SQL editor)
```sql
-- volume + freshness per source
select source, type, count(*), min(occurred_at), max(occurred_at) from events group by 1,2 order by 1,2;
-- how much is actually usable (matched + verified)
select type, status, count(*) from events group by 1,2 order by 1,2;
-- fill rates for metric inputs
select count(*) filter (where attributes->>'lateCause' is null)::float / nullif(count(*),0) as late_without_cause from events where type='load';
select count(*) filter (where driver_id is null)::float / nullif(count(*),0) as violations_unmatched from events where type='violation';
select count(*) filter (where attributes->>'fault' = 'pending' or attributes->>'fault' is null) as accidents_pending from events where type='accident';
-- plausibility: compare with FMCSA's own inspection count for each DOT (QCMobile carrier.driverInsp)
select company_id, count(*) from events where type='inspection' and occurred_at > now() - interval '24 months' group by 1;
```

## Gaps and rollups
- **Data gaps:** all loads, not just late ones (on-time denominator); DataTruck home-time table; Samsara IFTA miles; GPS on inspections; county centroid table; FMCSA crash dataset ID unconfirmed; CSA percentiles hidden for property carriers.
- **Rollup needed:** screens recompute scores from up to 36 months of `events` on each request. Fine for ~150 drivers (~3k events/yr). Past ~50k events, read `driver_scores_daily` / `driver_scores_monthly` and pre-aggregated `state_violations_90d` instead (tables planned in the prompt, section 10).
