-- 0014: "Filed" - an incoming email that needs nothing from anyone is closed at triage, without a draft.
-- It is not an approval: nothing leaves the board, and the tier 3 rules for Approved and Completed are untouched.
-- An agent may file only an incoming email, only straight from triage. Only a person reopens a filed item.
insert into statuses (key, sort, grp) values ('Filed', 9, 'cleared') on conflict do nothing;
insert into status_transitions (from_status, to_status) values ('Ingested','Filed'), ('Filed','Queued'), ('Filed','Escalated to Founder') on conflict do nothing;

create or replace function work_items_filed_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'Filed' and old.status is distinct from 'Filed' and acting_kind() = 'agent' then
    if old.status <> 'Ingested' or coalesce(new.payload_ref, '') not like 'mail|%' or new.external then
      raise exception 'an agent files only an incoming email, straight from triage';
    end if;
  end if;
  if old.status = 'Filed' and new.status is distinct from 'Filed' and acting_kind() <> 'person' then
    raise exception 'only a person reopens a filed item';
  end if;
  return new;
end $$;
create trigger work_items_filed_guard before update on work_items for each row execute function work_items_filed_guard();
