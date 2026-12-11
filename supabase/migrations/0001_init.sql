-- Command Board, Phase 1 schema.
-- Rules enforced here, not only in the app:
--   1. agent_audit_log is append-only.
--   2. work_items hold a pointer (payload_ref), never a copy of a client record.
--   3. idempotency_key is unique per tenant.
--   4. Status moves follow status_transitions; tier 3 items need a person to approve.

create extension if not exists pgcrypto;

create table tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table members (
  tenant_id uuid not null references tenants(id) on delete cascade,
  email text not null,
  role text not null default 'owner' check (role in ('owner','delegate','staff')),
  created_at timestamptz not null default now(),
  primary key (tenant_id, email)
);

create table tenant_settings (
  tenant_id uuid primary key references tenants(id) on delete cascade,
  agents_paused boolean not null default false,
  paused_entities text[] not null default '{}',
  daily_spend_cap_usd numeric not null default 5,
  resend_after_minutes int not null default 120,
  top_after_minutes int not null default 240,
  stale_after_minutes int not null default 1440,
  updated_at timestamptz not null default now()
);

create table entities (
  tenant_id uuid not null references tenants(id) on delete cascade,
  key text not null,
  label text not null,
  color text not null default '#475467',
  sort int not null default 0,
  active boolean not null default true,
  primary key (tenant_id, key)
);

create table actors (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('agent','person')),
  role text not null,
  licensed_for text[] not null default '{}',
  active boolean not null default true,
  unique (tenant_id, name)
);

create table statuses (
  key text primary key,
  sort int not null,
  grp text not null check (grp in ('needs_you','with_agents','in_review','cleared'))
);

create table status_transitions (
  from_status text not null references statuses(key),
  to_status text not null references statuses(key),
  primary key (from_status, to_status)
);

create table work_items (
  item_id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  entity text not null,
  category text not null default 'General',
  title text not null,
  summary text,
  source_agent text not null default 'You',
  assigned_executor text not null default 'Unassigned',
  reviewer_agent text not null default 'Reviewer agent',
  status text not null default 'Ingested' references statuses(key),
  priority text not null default 'Normal' check (priority in ('Critical','High','Normal','Low')),
  tier int not null default 3 check (tier in (1,2,3)),
  payload_ref text,
  source_note text,
  draft_output text,
  review_notes text,
  requires_human_approval boolean generated always as (tier = 3) stored,
  external boolean not null default false,
  due_by timestamptz,
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, entity) references entities(tenant_id, key),
  unique (tenant_id, idempotency_key)
);
create index work_items_tenant_status on work_items (tenant_id, status);

create table agent_audit_log (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  item_id uuid references work_items(item_id) on delete restrict,
  actor text not null,
  actor_kind text not null check (actor_kind in ('agent','person','rules','system')),
  action text not null,
  from_status text,
  to_status text,
  note text,
  diff jsonb,
  created_at timestamptz not null default now()
);
create index audit_tenant_time on agent_audit_log (tenant_id, created_at desc);
create index audit_item on agent_audit_log (item_id, created_at desc);

create table rule_checks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  entity text not null,            -- an entity key, or 'All'
  category text,
  rule_key text not null,
  description text not null,
  severity text not null check (severity in ('block','flag')),
  active boolean not null default true,
  unique (tenant_id, entity, rule_key)
);

create table check_results (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  item_id uuid not null references work_items(item_id) on delete cascade,
  rule_key text not null,
  description text not null,
  passed boolean not null,
  detail text,
  created_at timestamptz not null default now()
);
create index check_results_item on check_results (item_id);

create table standing_approvals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  entity text not null,
  category text not null,
  template text not null,
  recipient_class text not null,
  approved_by text,
  approved_at timestamptz,
  revoked_at timestamptz
);

create table feeds (
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  status text not null default 'not connected' check (status in ('live','not connected')),
  last_synced_at timestamptz,
  primary key (tenant_id, name)
);

-- Who is acting -------------------------------------------------------------
create or replace function current_email() returns text
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create or replace function is_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m where m.tenant_id = t and lower(m.email) = current_email())
$$;

create or replace function acting_name() returns text
language sql stable as $$
  select coalesce(nullif(current_setting('app.actor', true), ''),
                  nullif(current_email(), ''), 'system')
$$;

create or replace function acting_kind() returns text
language sql stable as $$
  select case
    when nullif(current_setting('app.actor_kind', true), '') is not null then current_setting('app.actor_kind', true)
    when auth.uid() is not null then 'person'
    else 'system' end
$$;

-- Append-only audit log -----------------------------------------------------
create or replace function audit_no_change() returns trigger
language plpgsql as $$
begin
  raise exception 'agent_audit_log is append-only';
end $$;
create trigger audit_append_only before update or delete on agent_audit_log
for each row execute function audit_no_change();
create trigger audit_no_truncate before truncate on agent_audit_log
for each statement execute function audit_no_change();

-- State machine and automatic logging --------------------------------------
create or replace function work_items_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text := acting_name(); kind text := acting_kind();
begin
  if tg_op = 'INSERT' then
    if new.status not in ('Ingested') then
      raise exception 'a new item starts at Ingested';
    end if;
    return new;
  end if;

  new.updated_at := now();
  new.tenant_id := old.tenant_id;
  new.created_at := old.created_at;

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
  end if;
  return new;
end $$;
create trigger work_items_guard_t before insert or update on work_items
for each row execute function work_items_guard();

create or replace function work_items_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text := acting_name(); kind text := acting_kind();
begin
  if tg_op = 'INSERT' then
    insert into agent_audit_log (tenant_id, item_id, actor, actor_kind, action, to_status, note)
    values (new.tenant_id, new.item_id, who, kind, case when kind = 'person' then 'captured' else 'ingested' end, new.status, new.title);
    return new;
  end if;
  if new.draft_output is distinct from old.draft_output then
    insert into agent_audit_log (tenant_id, item_id, actor, actor_kind, action, note, diff)
    values (new.tenant_id, new.item_id, who, kind,
            case when kind = 'person' then 'manual_edit' else 'draft_written' end,
            case when kind = 'person' then 'Draft edited by hand' else 'Draft written' end,
            jsonb_build_object('before', old.draft_output, 'after', new.draft_output));
  end if;
  if new.assigned_executor is distinct from old.assigned_executor then
    insert into agent_audit_log (tenant_id, item_id, actor, actor_kind, action, note)
    values (new.tenant_id, new.item_id, who, kind, 'assignment', old.assigned_executor || ' to ' || new.assigned_executor);
  end if;
  if new.status is distinct from old.status then
    insert into agent_audit_log (tenant_id, item_id, actor, actor_kind, action, from_status, to_status, note)
    values (new.tenant_id, new.item_id, who, kind, 'status_change', old.status, new.status,
            case when new.status = 'Needs Revision' then new.review_notes end);
  end if;
  return new;
end $$;
create trigger work_items_log_t after insert or update on work_items
for each row execute function work_items_log();

-- Row-level security: a signed-in member sees only their tenant -------------
alter table tenants enable row level security;
alter table members enable row level security;
alter table tenant_settings enable row level security;
alter table entities enable row level security;
alter table actors enable row level security;
alter table statuses enable row level security;
alter table status_transitions enable row level security;
alter table work_items enable row level security;
alter table agent_audit_log enable row level security;
alter table rule_checks enable row level security;
alter table check_results enable row level security;
alter table standing_approvals enable row level security;
alter table feeds enable row level security;

create policy tenants_read on tenants for select to authenticated using (is_member(id));
create policy members_read on members for select to authenticated using (is_member(tenant_id));
create policy settings_read on tenant_settings for select to authenticated using (is_member(tenant_id));
create policy settings_write on tenant_settings for update to authenticated using (is_member(tenant_id)) with check (is_member(tenant_id));
create policy entities_all on entities for all to authenticated using (is_member(tenant_id)) with check (is_member(tenant_id));
create policy actors_all on actors for all to authenticated using (is_member(tenant_id)) with check (is_member(tenant_id));
create policy statuses_read on statuses for select to authenticated using (true);
create policy transitions_read on status_transitions for select to authenticated using (true);
create policy items_read on work_items for select to authenticated using (is_member(tenant_id));
create policy items_insert on work_items for insert to authenticated with check (is_member(tenant_id));
create policy items_update on work_items for update to authenticated using (is_member(tenant_id)) with check (is_member(tenant_id));
create policy audit_read on agent_audit_log for select to authenticated using (is_member(tenant_id));
create policy rules_all on rule_checks for all to authenticated using (is_member(tenant_id)) with check (is_member(tenant_id));
create policy results_read on check_results for select to authenticated using (is_member(tenant_id));
create policy standing_all on standing_approvals for all to authenticated using (is_member(tenant_id)) with check (is_member(tenant_id));
create policy feeds_read on feeds for select to authenticated using (is_member(tenant_id));

revoke all on all tables in schema public from anon;
revoke update, delete, truncate on agent_audit_log from authenticated, anon;
revoke insert on agent_audit_log from authenticated, anon;
revoke execute on function is_member(uuid) from anon;
