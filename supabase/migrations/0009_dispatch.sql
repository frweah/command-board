-- 0009: sending. Off by default. A send can start only for an approved outside item, by the owner or a delegate,
-- after a test message from the same mailbox connection has gone to the owner. Each item is sent at most once.
alter table tenant_settings add column sending_enabled boolean not null default false;
alter table tenant_settings add column sending_tested text[] not null default '{}';

create table dispatches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  item_id uuid references work_items(item_id) on delete restrict,
  kind text not null check (kind in ('test','item')),
  connection text not null,
  from_addr text not null,
  to_addr text not null,
  cc_addr text not null default '',
  subject text not null,
  status text not null default 'sending' check (status in ('sending','sent','failed')),
  detail text,
  crm_note text,
  sent_by text not null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create unique index dispatches_once on dispatches (item_id) where status in ('sending','sent');
create index dispatches_tenant_time on dispatches (tenant_id, created_at desc);
alter table dispatches enable row level security;
create policy dispatches_read on dispatches for select to authenticated using (is_member(tenant_id));
-- No insert or update policy: rows change only through the two functions below.

create or replace function dispatch_begin(p_item uuid, p_connection text, p_from text, p_to text, p_cc text, p_subject text)
returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid; s tenant_settings%rowtype; w work_items%rowtype; r text; new_id uuid;
  addr constant text := '^[A-Za-z0-9._%+''-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'; a text;
begin
  if p_item is null then
    select m.tenant_id into t from members m where lower(m.email) = current_email() order by m.created_at limit 1;
  else
    select * into w from work_items where item_id = p_item;
    t := w.tenant_id;
  end if;
  if t is null or not is_member(t) then raise exception 'Not found.'; end if;
  r := member_role(t);
  select * into s from tenant_settings where tenant_id = t;
  if not s.sending_enabled then raise exception 'Sending is switched off in Settings.'; end if;
  if s.agents_paused then raise exception 'The kill switch is on. Nothing is sent while it is on.'; end if;
  if coalesce(trim(p_subject), '') = '' then raise exception 'A subject is needed.'; end if;
  if p_connection not in ('microsoft', 'microsoft-zion') or coalesce(p_from, '') !~ addr then raise exception 'No sending mailbox.'; end if;
  foreach a in array string_to_array(coalesce(p_to, '') || case when coalesce(p_cc, '') <> '' then ',' || p_cc else '' end, ',') loop
    if trim(a) !~ addr then raise exception 'That does not look like an email address: %', left(trim(a), 80); end if;
  end loop;
  if p_item is null then
    if r <> 'owner' then raise exception 'Only the owner can send a test.'; end if;
    if lower(trim(p_to)) <> current_email() or coalesce(p_cc, '') <> '' then raise exception 'A test goes only to your own sign-in address.'; end if;
  else
    if r not in ('owner', 'delegate') then raise exception 'Only the owner or a delegate can send.'; end if;
    if w.status <> 'Approved' then raise exception 'Only an approved item can be sent.'; end if;
    if not w.external then raise exception 'This item is not marked as going outside.'; end if;
    if coalesce(trim(w.draft_output), '') = '' then raise exception 'There is no draft to send.'; end if;
    if not (p_connection = any (s.sending_tested)) then raise exception 'Send a test from this mailbox first, in Settings.'; end if;
  end if;
  begin
    insert into dispatches (tenant_id, item_id, kind, connection, from_addr, to_addr, cc_addr, subject, sent_by)
    values (t, p_item, case when p_item is null then 'test' else 'item' end, p_connection, lower(p_from), lower(trim(p_to)), lower(coalesce(p_cc, '')), left(p_subject, 300), current_email())
    returning id into new_id;
  exception when unique_violation then
    raise exception 'This item has already been sent, or a send is in progress.';
  end;
  return new_id;
end $$;

create or replace function dispatch_end(p_id uuid, p_ok boolean, p_detail text, p_crm text)
returns void language plpgsql security definer set search_path = public as $$
declare x dispatches%rowtype;
begin
  select * into x from dispatches where id = p_id and status = 'sending' and sent_by = current_email() for update;
  if not found then raise exception 'No send in progress with that id.'; end if;
  update dispatches set status = case when p_ok then 'sent' else 'failed' end, detail = left(p_detail, 500), crm_note = left(p_crm, 500), finished_at = now() where id = p_id;
  if x.kind = 'test' and p_ok then
    update tenant_settings set sending_tested = array(select distinct unnest(sending_tested || x.connection)), updated_at = now() where tenant_id = x.tenant_id;
  end if;
  if x.kind = 'item' then
    insert into agent_audit_log (tenant_id, item_id, actor, actor_kind, action, note)
    values (x.tenant_id, x.item_id, current_email(), 'person', case when p_ok then 'sent' else 'send_failed' end,
            'From ' || x.from_addr || ' to ' || x.to_addr || case when x.cc_addr <> '' then ', copy to ' || x.cc_addr else '' end
            || case when coalesce(p_crm, '') <> '' then '. CRM: ' || left(p_crm, 200) else '' end
            || case when not p_ok then '. ' || left(coalesce(p_detail, ''), 200) else '' end);
    if p_ok then update work_items set status = 'Completed' where item_id = x.item_id and status = 'Approved'; end if;
  end if;
end $$;

revoke execute on function dispatch_begin(uuid, text, text, text, text, text) from anon, public;
revoke execute on function dispatch_end(uuid, boolean, text, text) from anon, public;
grant execute on function dispatch_begin(uuid, text, text, text, text, text) to authenticated;
grant execute on function dispatch_end(uuid, boolean, text, text) to authenticated;
