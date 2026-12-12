-- Approved by the owner on 11 Dec 2026. A floor row that names an exact category is more specific than a
-- wildcard row for the same business, so it decides that category's floor. Everything the owner has not named
-- still falls to the wildcard row, which keeps Tax, Insurance and Mortgage pinned to him by default. An outside
-- message is still tier 2 at the very least, so nothing here can make one clear with no approval at all.
create or replace function tier_floor(t uuid, e text, c text, ext boolean) returns int
language sql stable security definer set search_path = public as $$
  select greatest(
    coalesce(
      (select max(min_tier) from tier_floors f
        where f.tenant_id = t and f.entity in (e, '*') and lower(f.category) = lower(c)),
      (select max(min_tier) from tier_floors f
        where f.tenant_id = t and f.entity in (e, '*') and f.category = '*'),
      1),
    case when ext then 2 else 1 end)
$$;

-- The one exemption: confirming the time and place of an appointment is not licensed work. Tier 2 means it still
-- has to match an approved template word for word, and every rule check still runs on it.
insert into tier_floors (tenant_id, entity, category, min_tier)
select id, 'Tax', 'Appointment confirmation', 2 from tenants
on conflict do nothing;
