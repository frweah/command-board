-- 0018: per-call spending, so the owner can see which agent and which item the money went to.
-- model_calls holds the real tokens and the real dollars for each model call. model_usage is unchanged: it keeps
-- the Azure-equivalent daily total the spend cap reads, so the cap behaves exactly as before.
create table model_calls (
  id bigserial primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  item_id uuid references work_items(item_id) on delete set null,
  actor text,
  purpose text not null,
  provider text not null,
  input_tokens bigint not null,
  output_tokens bigint not null,
  cost_usd numeric(12,6) not null,
  created_at timestamptz not null default now()
);
create index model_calls_day on model_calls (tenant_id, created_at desc);
create index model_calls_item on model_calls (item_id);
alter table model_calls enable row level security;
create policy calls_read on model_calls for select to authenticated using (is_member(tenant_id));
revoke all on model_calls from anon;
revoke insert, update, delete, truncate on model_calls from authenticated;

-- One model call: the detail row, and the daily total the cap reads.
create or replace function record_call(p_tenant uuid, p_in bigint, p_out bigint, p_cost numeric,
  p_az_in bigint, p_az_out bigint, p_item uuid, p_actor text, p_purpose text, p_provider text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_tenant) then raise exception 'not allowed'; end if;
  insert into model_calls (tenant_id, item_id, actor, purpose, provider, input_tokens, output_tokens, cost_usd)
  values (p_tenant, p_item, left(nullif(coalesce(p_actor, ''), ''), 80), left(coalesce(nullif(p_purpose, ''), 'other'), 40),
          left(coalesce(nullif(p_provider, ''), 'azure'), 20), greatest(coalesce(p_in, 0), 0), greatest(coalesce(p_out, 0), 0),
          greatest(coalesce(p_cost, 0), 0));
  insert into model_usage (tenant_id, day, calls, input_tokens, output_tokens)
  values (p_tenant, (now() at time zone 'America/Denver')::date, 1, greatest(coalesce(p_az_in, 0), 0), greatest(coalesce(p_az_out, 0), 0))
  on conflict (tenant_id, day) do update
    set calls = model_usage.calls + 1,
        input_tokens = model_usage.input_tokens + excluded.input_tokens,
        output_tokens = model_usage.output_tokens + excluded.output_tokens;
end $$;
revoke execute on function record_call(uuid, bigint, bigint, numeric, bigint, bigint, uuid, text, text, text) from anon, public;
grant execute on function record_call(uuid, bigint, bigint, numeric, bigint, bigint, uuid, text, text, text) to authenticated;

-- What the board shows: the window's spend by day, by agent, by kind of work, and per item.
create or replace function spend_board(p_days int default 7) returns jsonb
language sql stable security definer set search_path = public as $$
  with w as (select greatest(least(coalesce(p_days, 7), 31), 1) as days),
  c as (
    select m.* from model_calls m
     where is_member(m.tenant_id)
       and (m.created_at at time zone 'America/Denver')::date
           > (now() at time zone 'America/Denver')::date - (select days from w)
  )
  select jsonb_build_object(
    'days', (select days from w),
    'today', (select round(coalesce(sum(cost_usd), 0), 4) from c
               where (created_at at time zone 'America/Denver')::date = (now() at time zone 'America/Denver')::date),
    'total', (select round(coalesce(sum(cost_usd), 0), 4) from c),
    'calls', (select count(*) from c),
    'by_day', (select coalesce(jsonb_agg(jsonb_build_object('day', d, 'cost', cost, 'calls', n) order by d desc), '[]'::jsonb)
                 from (select (created_at at time zone 'America/Denver')::date as d, round(sum(cost_usd), 4) as cost, count(*) as n
                         from c group by 1) z),
    'by_actor', (select coalesce(jsonb_agg(jsonb_build_object('name', a, 'cost', cost, 'calls', n) order by cost desc), '[]'::jsonb)
                   from (select coalesce(actor, 'not on an item') as a, round(sum(cost_usd), 4) as cost, count(*) as n
                           from c group by 1) z),
    'by_purpose', (select coalesce(jsonb_agg(jsonb_build_object('name', p, 'cost', cost, 'calls', n) order by cost desc), '[]'::jsonb)
                     from (select purpose as p, round(sum(cost_usd), 4) as cost, count(*) as n from c group by 1) z),
    'by_provider', (select coalesce(jsonb_agg(jsonb_build_object('name', pr, 'cost', cost, 'calls', n) order by cost desc), '[]'::jsonb)
                      from (select provider as pr, round(sum(cost_usd), 4) as cost, count(*) as n from c group by 1) z),
    'by_item', (select coalesce(jsonb_object_agg(item_id, cost), '{}'::jsonb)
                  from (select item_id, round(sum(cost_usd), 4) as cost from c where item_id is not null group by 1) z)
  )
$$;
revoke execute on function spend_board(int) from anon, public;
grant execute on function spend_board(int) to authenticated;
