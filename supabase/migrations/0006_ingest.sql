-- A watcher or the Chief-of-Staff agent adds an item. Same checks as agent_step; a repeat of the same
-- idempotency key adds nothing. p_escalate sends a founder-only decision straight to Needs you.
create or replace function agent_ingest(p_actor text, p_item jsonb, p_escalate boolean default false)
returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid; s tenant_settings%rowtype; new_id uuid;
begin
  select m.tenant_id into t from members m where lower(m.email) = current_email() limit 1;
  if t is null then raise exception 'not allowed'; end if;
  if not exists (select 1 from actors a where a.tenant_id = t and a.name = p_actor and a.kind = 'agent' and a.active) then
    raise exception 'unknown agent';
  end if;
  select * into s from tenant_settings where tenant_id = t;
  if s.agents_paused or (p_item->>'entity') = any (s.paused_entities) then raise exception 'agents are paused'; end if;
  if coalesce(p_item->>'idempotency_key', '') = '' then raise exception 'an ingested item needs an idempotency key'; end if;

  perform set_config('app.actor', p_actor, true);
  perform set_config('app.actor_kind', 'agent', true);
  insert into work_items (tenant_id, entity, category, title, summary, source_agent, priority, tier, payload_ref, source_note, external, due_by, idempotency_key)
  values (t, p_item->>'entity', coalesce(p_item->>'category', 'General'), left(p_item->>'title', 200), p_item->>'summary', p_actor,
          coalesce(p_item->>'priority', 'Normal'), coalesce((p_item->>'tier')::int, 1), p_item->>'payload_ref', p_item->>'source_note',
          coalesce((p_item->>'external')::boolean, false), (p_item->>'due_by')::timestamptz, p_item->>'idempotency_key')
  on conflict (tenant_id, idempotency_key) do nothing
  returning item_id into new_id;
  if new_id is not null and p_escalate then
    update work_items set status = 'Escalated to Founder', tier = 3 where item_id = new_id;
  end if;
  perform set_config('app.actor', '', true);
  perform set_config('app.actor_kind', '', true);
  return new_id;
end $$;
revoke execute on function agent_ingest(text, jsonb, boolean) from anon, public;
grant execute on function agent_ingest(text, jsonb, boolean) to authenticated;
