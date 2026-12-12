-- The existing floor names "Billing follow-up". The new template's category is "Payment follow-up", which that
-- row does not match, so a payment chase would have sat at tier 2 and could have cleared on a template. This
-- pins it to the owner, like the billing floor beside it. Tightening only.
insert into tier_floors (tenant_id, entity, category, min_tier)
select id, 'Zion Voc Rehab', 'Payment follow-up', 3 from tenants
on conflict do nothing;
