-- Owner's decision (Dec 22, 2026): "repeat violation" alerts start at 3 violations, not 2.
-- New installs get 3 from the built-in rules. Where rules were saved from Settings with the old value, save a new version
-- that changes only this number. Any other value was chosen on purpose and stays.
insert into public.rule_versions (version, ruleset)
select version + 1,
  jsonb_set(jsonb_set(jsonb_set(ruleset, '{patterns,driverRepeat,minEvents}', '3'), '{version}', to_jsonb(version + 1)), '{createdAt}', to_jsonb(now()))
from (select version, ruleset from public.rule_versions order by version desc limit 1) latest
where ruleset #>> '{patterns,driverRepeat,minEvents}' = '2';
