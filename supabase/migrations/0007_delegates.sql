-- Phase 4: delegates, owner-only controls, tier 2 for outside messages, promotion suggestions.

alter table tenant_settings add column promote_after int not null default 20;

create or replace function member_role(t uuid) returns text
language sql stable security definer set search_path = public as $$
  select m.role from members m where m.tenant_id = t and lower(m.email) = current_email()
$$;
revoke execute on function member_role(uuid) from anon, public;
grant execute on function member_role(uuid) to authenticated;

-- An outside message is tier 2 at least: it clears without the owner only on an exact match to a template
-- the owner approved. The always-tier-3 work is listed in tier_floors.
create or replace function tier_floor(t uuid, e text, c text, ext boolean) returns int
language sql stable security definer set search_path = public as $$
  select greatest(
    coalesce((select max(min_tier) from tier_floors f
              where f.tenant_id = t and f.entity in (e, '*') and (f.category = '*' or lower(f.category) = lower(c))), 1),
    case when ext then 2 else 1 end)
$$;
insert into tier_floors (tenant_id, entity, category, min_tier)
select id, 'Zion Voc Rehab', 'Billing follow-up', 3 from tenants on conflict do nothing;

create or replace function work_items_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text := acting_name(); kind text := acting_kind(); s tenant_settings%rowtype;
begin
  if tg_op = 'INSERT' then
    if new.status not in ('Ingested') then
      raise exception 'a new item starts at Ingested';
    end if;
    if kind <> 'person' then
      new.tier := greatest(new.tier, tier_floor(new.tenant_id, new.entity, new.category, new.external));
    end if;
    return new;
  end if;

  new.updated_at := now();
  new.tenant_id := old.tenant_id;
  new.created_at := old.created_at;

  if kind = 'agent' then
    -- The kill switch stops every agent write.
    select * into s from tenant_settings where tenant_id = old.tenant_id;
    if s.agents_paused or old.entity = any (s.paused_entities) or new.entity = any (s.paused_entities) then
      raise exception 'agents are paused';
    end if;
    -- An agent can raise a tier and can never lower it, nor go under the floor.
    new.tier := greatest(new.tier, old.tier, tier_floor(new.tenant_id, new.entity, new.category, new.external));
    -- An agent cannot unmark an item as going outside.
    new.external := new.external or old.external;
  end if;

  -- Staff cannot lower a tier; the owner and delegates can.
  if kind = 'person' and new.tier < old.tier and coalesce(member_role(old.tenant_id), '') not in ('owner','delegate') then
    raise exception 'only the owner or a delegate lowers a tier';
  end if;

  if new.status is distinct from old.status then
    if not exists (select 1 from status_transitions t where t.from_status = old.status and t.to_status = new.status) then
      raise exception 'move from % to % is not allowed', old.status, new.status;
    end if;
    -- A tier 3 item reaches Approved or Completed only through a person.
    if new.tier = 3 and new.status in ('Approved','Completed') and old.status <> 'Approved' and kind <> 'person' then
      raise exception 'a tier 3 item needs a person to approve it';
    end if;
    -- And that person is the owner or a named delegate, never other staff.
    if new.tier = 3 and new.status in ('Approved','Completed') and old.status <> 'Approved' and kind = 'person'
       and coalesce(member_role(old.tenant_id), '') not in ('owner','delegate') then
      raise exception 'only the owner or a delegate approves a tier 3 item';
    end if;
    -- Nothing skips review: only the reviewer or a person leaves Pending Review.
    if old.status = 'Pending Review' and kind = 'agent' and who <> new.reviewer_agent then
      raise exception 'only the reviewer may move an item out of Pending Review';
    end if;
    -- Send back needs a reason.
    if new.status = 'Needs Revision' and (new.review_notes is null or btrim(new.review_notes) = ''
        or new.review_notes is not distinct from old.review_notes) then
      raise exception 'sending an item back needs a new note';
    end if;
    if kind = 'agent' then
      -- No agent clears an item that has a failed blocking rule check.
      if new.status in ('Approved','Completed') and exists (
           select 1 from check_results c where c.item_id = new.item_id and not c.superseded and not c.passed and c.severity = 'block') then
        raise exception 'a blocking rule check failed: a person must decide';
      end if;
      -- Two agent revision rounds at most; after that the item goes to a person.
      if new.status = 'Needs Revision' and (
           select count(*) from agent_audit_log l where l.item_id = new.item_id and l.action = 'status_change'
             and l.to_status = 'Needs Revision' and l.actor_kind = 'agent') >= 2 then
        raise exception 'revision limit reached: escalate instead';
      end if;
    end if;
  end if;
  return new;
end $$;

-- Controls only the owner changes: settings and the kill switch, standing approvals, outside connections.
drop policy settings_write on tenant_settings;
create policy settings_write on tenant_settings for update to authenticated
  using (member_role(tenant_id) = 'owner') with check (member_role(tenant_id) = 'owner');
drop policy standing_all on standing_approvals;
create policy standing_read on standing_approvals for select to authenticated using (is_member(tenant_id));
create policy standing_insert on standing_approvals for insert to authenticated with check (member_role(tenant_id) = 'owner');
create policy standing_update on standing_approvals for update to authenticated
  using (member_role(tenant_id) = 'owner') with check (member_role(tenant_id) = 'owner');
drop policy connections_all on connections;
create policy connections_read on connections for select to authenticated using (is_member(tenant_id));
create policy connections_insert on connections for insert to authenticated with check (member_role(tenant_id) = 'owner');
-- Any member's session may store a refreshed token: the value is ciphertext only the server can make or read.
create policy connections_update on connections for update to authenticated using (is_member(tenant_id)) with check (is_member(tenant_id));

-- The owner adds or removes a delegate or staff member. An owner is never added or removed here.
create or replace function member_add(p_email text, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare t uuid; e text := lower(btrim(p_email));
begin
  select m.tenant_id into t from members m where lower(m.email) = current_email() and m.role = 'owner' limit 1;
  if t is null then raise exception 'only the owner manages people'; end if;
  if p_role not in ('delegate','staff') then raise exception 'role must be delegate or staff'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'that is not an email address'; end if;
  if exists (select 1 from members where tenant_id = t and lower(email) = e and role = 'owner') then raise exception 'that person is an owner'; end if;
  insert into members (tenant_id, email, role) values (t, e, p_role)
    on conflict (tenant_id, email) do update set role = excluded.role;
  insert into actors (tenant_id, name, kind, role, active) values (t, e, 'person', p_role, true)
    on conflict (tenant_id, name) do update set role = excluded.role, active = true;
  insert into agent_audit_log (tenant_id, actor, actor_kind, action, note)
    values (t, current_email(), 'person', 'member_added', e || ' as ' || p_role);
end $$;
create or replace function member_remove(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare t uuid; e text := lower(btrim(p_email));
begin
  select m.tenant_id into t from members m where lower(m.email) = current_email() and m.role = 'owner' limit 1;
  if t is null then raise exception 'only the owner manages people'; end if;
  delete from members where tenant_id = t and lower(email) = e and role <> 'owner';
  if not found then raise exception 'no delegate or staff member has that address'; end if;
  update actors set active = false where tenant_id = t and name = e and kind = 'person';
  insert into agent_audit_log (tenant_id, actor, actor_kind, action, note)
    values (t, current_email(), 'person', 'member_removed', e);
end $$;
revoke execute on function member_add(text, text) from anon, public;
revoke execute on function member_remove(text) from anon, public;
grant execute on function member_add(text, text) to authenticated;
grant execute on function member_remove(text) to authenticated;

-- Outside messages the owner or a delegate has approved unedited often enough to be worth a template.
create or replace function promotion_candidates()
returns table (entity text, category text, approvals bigint, last_item uuid)
language sql stable security definer set search_path = public as $$
  select w.entity, w.category, count(*), (array_agg(w.item_id order by w.updated_at desc))[1]
    from work_items w
   where is_member(w.tenant_id) and w.external and w.status in ('Approved','Completed')
     and tier_floor(w.tenant_id, w.entity, w.category, true) < 3
     and exists (select 1 from agent_audit_log l where l.item_id = w.item_id and l.action = 'status_change'
                  and l.from_status = 'Escalated to Founder' and l.to_status in ('Approved','Completed') and l.actor_kind = 'person')
     and not exists (select 1 from agent_audit_log l where l.item_id = w.item_id and l.action = 'manual_edit')
     and not exists (select 1 from standing_approvals s where s.tenant_id = w.tenant_id and s.entity = w.entity
                      and lower(s.category) = lower(w.category) and s.revoked_at is null)
   group by w.tenant_id, w.entity, w.category
  having count(*) >= (select ts.promote_after from tenant_settings ts where ts.tenant_id = w.tenant_id)
$$;
revoke execute on function promotion_candidates() from anon, public;
grant execute on function promotion_candidates() to authenticated;
