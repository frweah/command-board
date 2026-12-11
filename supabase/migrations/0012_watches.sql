-- 0012: the watch list. Each row is a topic the Research agent looks into on a schedule, raising an item only when something is new.
create table watches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  topic text not null check (char_length(topic) between 3 and 400),
  entity text not null default 'Executive',
  every_hours int not null default 24 check (every_hours between 1 and 720),
  active boolean not null default true,
  last_run_at timestamptz,
  last_result text,
  created_by text not null default current_email(),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, entity) references entities(tenant_id, key)
);
alter table watches enable row level security;
create policy watches_read on watches for select to authenticated using (is_member(tenant_id));
create policy watches_insert on watches for insert to authenticated with check (member_role(tenant_id) in ('owner','delegate'));
create policy watches_update on watches for update to authenticated using (member_role(tenant_id) in ('owner','delegate')) with check (member_role(tenant_id) in ('owner','delegate'));
create policy watches_delete on watches for delete to authenticated using (member_role(tenant_id) in ('owner','delegate'));
