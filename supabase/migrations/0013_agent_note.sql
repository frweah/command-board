-- 0013: lets the agent chain write a plain note into the audit log, used to count recoveries of an unfinished step.
create or replace function agent_note(p_item uuid, p_actor text, p_action text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare it work_items%rowtype;
begin
  select * into it from work_items where item_id = p_item;
  if not found or not is_member(it.tenant_id) then raise exception 'not allowed'; end if;
  if p_action not in ('recovery') then raise exception 'unknown note'; end if;
  if not exists (select 1 from actors a where a.tenant_id = it.tenant_id and a.name = p_actor and a.kind = 'agent' and a.active) then raise exception 'unknown agent'; end if;
  insert into agent_audit_log (tenant_id, item_id, actor, actor_kind, action, note) values (it.tenant_id, p_item, p_actor, 'agent', p_action, left(p_note, 300));
end $$;
revoke execute on function agent_note(uuid, text, text, text) from anon, public;
grant execute on function agent_note(uuid, text, text, text) to authenticated;
