-- The question channel.
-- An agent that cannot finish for want of one fact only the owner holds asks for it, the item parks, and the
-- next run resumes from the answer. The model proposes the question; this code decides whether it is allowed:
-- a cap per item, no repeats, and only from an item actually being worked on. A parked item is not in the
-- agent loop's query at all, so it costs nothing while it waits.

create table if not exists item_questions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  item_id uuid not null references work_items(item_id) on delete cascade,
  asked_by text not null,
  question text not null,
  options jsonb not null default '[]'::jsonb,
  asked_at timestamptz not null default now(),
  answer text,
  answered_by text,
  answered_at timestamptz
);
create index if not exists item_questions_item on item_questions (item_id, asked_at desc);
create index if not exists item_questions_open on item_questions (tenant_id, asked_at) where answer is null;

alter table item_questions enable row level security;
drop policy if exists item_questions_read on item_questions;
create policy item_questions_read on item_questions for select using (is_member(tenant_id));
-- No insert or update policy on purpose: both go through the two functions below.

-- How long an unanswered question may sit before the item goes to the owner as an ordinary escalation.
alter table tenant_settings add column if not exists question_stale_hours integer not null default 72;
-- How many questions one item may ask in its whole life.
alter table tenant_settings add column if not exists question_cap integer not null default 2;

-- The parked state sits in the needs_you group, so it lands in "Needs you" on the board with no UI change.
insert into statuses (key, sort, grp) values ('Waiting on You', 10, 'needs_you')
  on conflict (key) do nothing;

insert into status_transitions (from_status, to_status) values
  ('In Progress', 'Waiting on You'),
  ('Waiting on You', 'In Progress'),
  ('Waiting on You', 'Escalated to Founder')
  on conflict (from_status, to_status) do nothing;

-- An agent asks. Returns {ok:false, why} rather than raising when the question is simply not allowed,
-- so the caller can fall back to drafting or escalating instead of losing the run.
create or replace function agent_ask(p_item uuid, p_actor text, p_question text, p_options jsonb default '[]'::jsonb)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $$
declare it work_items%rowtype; s tenant_settings%rowtype; n integer; q text; qid uuid; opts jsonb;
begin
  select * into it from work_items where item_id = p_item for update;
  if not found or not is_member(it.tenant_id) then raise exception 'not allowed'; end if;
  if not exists (select 1 from actors a where a.tenant_id = it.tenant_id and a.name = p_actor and a.kind = 'agent' and a.active) then
    raise exception 'unknown agent';
  end if;
  if it.status <> 'In Progress' then
    return jsonb_build_object('ok', false, 'why', 'the item is not being worked on');
  end if;
  select * into s from tenant_settings where tenant_id = it.tenant_id;

  q := btrim(left(coalesce(p_question, ''), 300));
  if length(q) < 10 then return jsonb_build_object('ok', false, 'why', 'the question is too short to be answerable'); end if;

  select count(*) into n from item_questions where item_id = p_item;
  if n >= coalesce(s.question_cap, 2) then
    return jsonb_build_object('ok', false, 'why', 'this item has already used its ' || coalesce(s.question_cap, 2) || ' questions');
  end if;

  -- The same question twice is a loop, not a question.
  if exists (
    select 1 from item_questions
    where item_id = p_item
      and regexp_replace(lower(question), '[^a-z0-9]', '', 'g') = regexp_replace(lower(q), '[^a-z0-9]', '', 'g')
  ) then
    return jsonb_build_object('ok', false, 'why', 'that question has already been asked on this item');
  end if;

  opts := coalesce((select jsonb_agg(left(v, 80)) from (
            select v from jsonb_array_elements_text(coalesce(p_options, '[]'::jsonb)) as t(v)
            where btrim(v) <> '' limit 4) x), '[]'::jsonb);

  perform set_config('app.actor', p_actor, true);
  perform set_config('app.actor_kind', 'agent', true);

  insert into item_questions (tenant_id, item_id, asked_by, question, options)
  values (it.tenant_id, p_item, p_actor, q, opts)
  returning id into qid;

  update work_items set status = 'Waiting on You' where item_id = p_item;

  insert into agent_audit_log (tenant_id, item_id, actor, actor_kind, action, note)
  values (it.tenant_id, p_item, p_actor, 'agent', 'question', left(q, 300));

  perform set_config('app.actor', '', true);
  perform set_config('app.actor_kind', '', true);
  return jsonb_build_object('ok', true, 'id', qid);
end $$;

-- A person answers, and the item goes straight back to the agent that asked.
create or replace function question_answer(p_question uuid, p_answer text)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $$
declare r item_questions%rowtype; it work_items%rowtype; a text; who text;
begin
  if acting_kind() <> 'person' then raise exception 'only a person answers a question'; end if;
  select * into r from item_questions where id = p_question for update;
  if not found or not is_member(r.tenant_id) then raise exception 'not allowed'; end if;
  if r.answer is not null then return jsonb_build_object('ok', false, 'why', 'that question is already answered'); end if;

  a := btrim(left(coalesce(p_answer, ''), 2000));
  if a = '' then return jsonb_build_object('ok', false, 'why', 'an answer cannot be empty'); end if;

  select * into it from work_items where item_id = r.item_id for update;
  if it.status <> 'Waiting on You' then return jsonb_build_object('ok', false, 'why', 'the item has already moved on'); end if;

  who := current_email();
  update item_questions set answer = a, answered_by = who, answered_at = now() where id = p_question;
  update work_items set status = 'In Progress' where item_id = r.item_id;

  insert into agent_audit_log (tenant_id, item_id, actor, actor_kind, action, note)
  values (r.tenant_id, r.item_id, who, 'person', 'answer', left(a, 300));
  return jsonb_build_object('ok', true, 'item', r.item_id);
end $$;

revoke all on function agent_ask(uuid, text, text, jsonb) from public;
revoke all on function question_answer(uuid, text) from public;
grant execute on function agent_ask(uuid, text, text, jsonb) to authenticated, service_role;
grant execute on function question_answer(uuid, text) to authenticated, service_role;
