-- Owner's decision (Dec 22, 2026): equipment faults (ABS, wheel seals, windshield, fire extinguisher…) count on the truck, not the driver.
-- New installs get the longer list from the built-in rules. Where rules were saved from Settings, save a new version that adds the
-- missing codes and changes nothing else. A code someone took off the original list is not put back.
insert into public.rule_versions (version, ruleset)
select version + 1,
  jsonb_set(jsonb_set(jsonb_set(ruleset, '{truckFaultCodes}', ruleset -> 'truckFaultCodes' || missing), '{version}', to_jsonb(version + 1)), '{createdAt}', to_jsonb(now()))
from (select version, ruleset from public.rule_versions order by version desc limit 1) latest
cross join lateral (
  select jsonb_agg(code order by nr) as missing
  from unnest(array['393.13', '393.17', '393.19', '393.23', '393.24', '393.25', '393.26', '393.28', '393.30', '393.40', '393.41', '393.42',
    '393.43', '393.44', '393.46', '393.50', '393.51', '393.52', '393.53', '393.55', '393.60', '393.61', '393.65', '393.67',
    '393.68', '393.69', '393.70', '393.71', '393.76', '393.77', '393.78', '393.79', '393.80', '393.81', '393.82', '393.83',
    '393.84', '393.86', '393.88', '393.89', '393.90', '393.91', '393.93', '393.94', '393.95', '393.201', '393.203', '393.205',
    '393.209', '396.5', '396.7']) with ordinality as t(code, nr)
  where not ruleset -> 'truckFaultCodes' ? code
) added
where missing is not null and jsonb_typeof(ruleset -> 'truckFaultCodes') = 'array';
