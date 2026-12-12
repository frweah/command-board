-- 0016: routines. A routine is a standing job for one agent on a schedule. When it is due, an item is raised and
-- handed straight to that agent; the result goes through review and lands in Needs you (tier 3).
create table routines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  agent text not null,
  title text not null check (char_length(title) between 3 and 120),
  instruction text not null check (char_length(instruction) between 10 and 2000),
  entity text not null default 'Executive',
  every_hours int not null default 168 check (every_hours between 1 and 720),
  active boolean not null default true,
  last_run_at timestamptz,
  last_result text,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, entity) references entities(tenant_id, key)
);
alter table routines enable row level security;
create policy routines_read on routines for select to authenticated using (is_member(tenant_id));
create policy routines_insert on routines for insert to authenticated with check (member_role(tenant_id) = 'owner');
create policy routines_update on routines for update to authenticated using (member_role(tenant_id) in ('owner','delegate')) with check (member_role(tenant_id) in ('owner','delegate'));
create policy routines_delete on routines for delete to authenticated using (member_role(tenant_id) = 'owner');
-- Also applied with this migration, as data: brief corrections (current domains, Axiom client phone), three agents
-- switched on (Admin, CEO, Job search), and one seeded routine (Job search weekly shortlist).
