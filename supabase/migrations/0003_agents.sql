-- Phase 2: what the agent chain needs. Adds controls; relaxes none.

alter table work_items add column plan jsonb not null default '{}'::jsonb;
alter table check_results add column severity text not null default 'block' check (severity in ('block','flag'));
alter table check_results add column superseded boolean not null default false;

-- Minimum tier per entity and category. '*' matches any. A model can raise a tier, never lower it.
create table tier_floors (
  tenant_id uuid not null references tenants(id) on delete cascade,
  entity text not null,
  category text not null default '*',
  min_tier int not null check (min_tier in (1,2,3)),
  primary key (tenant_id, entity, category)
);
alter table tier_floors enable row level security;
create policy floors_read on tier_floors for select to authenticated using (is_member(tenant_id));
revoke all on tier_floors from anon;

insert into tier_floors (tenant_id, entity, category, min_tier)
select t.id, v.e, '*', 3 from tenants t, (values ('Mortgage'),('Insurance'),('Tax')) v(e);

create or replace function tier_floor(t uuid, e text, c text, ext boolean) returns int
language sql stable security definer set search_path = public as $$
  select greatest(
    coalesce((select max(min_tier) from tier_floors f
              where f.tenant_id = t and f.entity in (e, '*') and (f.category = '*' or lower(f.category) = lower(c))), 1),
    case when ext then 3 else 1 end)
$$;

-- Model spend, so the daily cap can stop the agents.
create table model_usage (
  tenant_id uuid not null references tenants(id) on delete cascade,
  day date not null,
  calls int not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  primary key (tenant_id, day)
);
alter table model_usage enable row level security;
create policy usage_read on model_usage for select to authenticated using (is_member(tenant_id));
revoke all on model_usage from anon;
revoke insert, update, delete, truncate on model_usage from authenticated;

create or replace function record_usage(p_tenant uuid, p_in bigint, p_out bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_tenant) then raise exception 'not allowed'; end if;
  insert into model_usage (tenant_id, day, calls, input_tokens, output_tokens)
  values (p_tenant, (now() at time zone 'America/Denver')::date, 1, greatest(p_in,0), greatest(p_out,0))
  on conflict (tenant_id, day) do update
    set calls = model_usage.calls + 1,
        input_tokens = model_usage.input_tokens + excluded.input_tokens,
        output_tokens = model_usage.output_tokens + excluded.output_tokens;
end $$;
revoke execute on function record_usage(uuid, bigint, bigint) from anon, public;
grant execute on function record_usage(uuid, bigint, bigint) to authenticated;

-- The guard, with every Phase 1 rule kept and four agent rules added.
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

  if new.status is distinct from old.status then
    if not exists (select 1 from status_transitions t where t.from_status = old.status and t.to_status = new.status) then
      raise exception 'move from % to % is not allowed', old.status, new.status;
    end if;
    -- A tier 3 item reaches Approved or Completed only through a person.
    if new.tier = 3 and new.status in ('Approved','Completed') and old.status <> 'Approved' and kind <> 'person' then
      raise exception 'a tier 3 item needs a person to approve it';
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

-- One agent step: checks the caller, the agent and the expected status, then writes as that agent.
create or replace function agent_step(p_item uuid, p_actor text, p_from text, p_patch jsonb, p_checks jsonb default null)
returns boolean
language plpgsql security definer set search_path = public as $$
declare it work_items%rowtype; c jsonb;
begin
  select * into it from work_items where item_id = p_item for update;
  if not found or not is_member(it.tenant_id) then raise exception 'not allowed'; end if;
  if it.status <> p_from then return false; end if;
  if not exists (select 1 from actors a where a.tenant_id = it.tenant_id and a.name = p_actor and a.kind = 'agent' and a.active) then
    raise exception 'unknown agent';
  end if;
  perform set_config('app.actor', p_actor, true);
  perform set_config('app.actor_kind', 'agent', true);

  if p_checks is not null then
    update check_results set superseded = true where item_id = p_item and not superseded;
    for c in select * from jsonb_array_elements(p_checks) loop
      insert into check_results (tenant_id, item_id, rule_key, description, passed, detail, severity)
      values (it.tenant_id, p_item, c->>'rule_key', c->>'description', (c->>'passed')::boolean, c->>'detail',
              coalesce(c->>'severity', 'block'));
    end loop;
    insert into agent_audit_log (tenant_id, item_id, actor, actor_kind, action, note)
    values (it.tenant_id, p_item, 'Rule checks', 'rules', 'rule_checks',
            (select count(*) filter (where (x->>'passed')::boolean) || ' passed, ' ||
                    count(*) filter (where not (x->>'passed')::boolean) || ' failed'
             from jsonb_array_elements(p_checks) x));
  end if;

  update work_items set
    entity = coalesce(p_patch->>'entity', entity),
    category = coalesce(p_patch->>'category', category),
    priority = coalesce(p_patch->>'priority', priority),
    tier = coalesce((p_patch->>'tier')::int, tier),
    summary = coalesce(p_patch->>'summary', summary),
    assigned_executor = coalesce(p_patch->>'assigned_executor', assigned_executor),
    draft_output = coalesce(p_patch->>'draft_output', draft_output),
    review_notes = coalesce(p_patch->>'review_notes', review_notes),
    external = coalesce((p_patch->>'external')::boolean, external),
    plan = plan || coalesce(p_patch->'plan', '{}'::jsonb),
    status = coalesce(p_patch->>'status', status)
  where item_id = p_item;

  perform set_config('app.actor', '', true);
  perform set_config('app.actor_kind', '', true);
  return true;
end $$;
revoke execute on function agent_step(uuid, text, text, jsonb, jsonb) from anon, public;
grant execute on function agent_step(uuid, text, text, jsonb, jsonb) to authenticated;
