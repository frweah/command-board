-- 0015: agents the owner defines. A custom agent is an actor with role 'custom', a standing brief, a home entity
-- and an engine (the Azure model, Grok with live search, or the lighter Grok). Only the owner writes these.
alter table actors add column instructions text check (instructions is null or char_length(instructions) <= 6000);
alter table actors add column home_entity text;
alter table actors add column engine text not null default 'azure' check (engine in ('azure','grok','grok-light'));

create or replace function actors_owner_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if acting_kind() = 'person' and coalesce(member_role(coalesce(new.tenant_id, old.tenant_id)), '') <> 'owner' then
    if tg_op = 'INSERT' and (new.role = 'custom' or new.instructions is not null) then raise exception 'only the owner adds an agent'; end if;
    if tg_op = 'UPDATE' and (new.instructions is distinct from old.instructions or new.engine is distinct from old.engine
        or (old.role = 'custom' and (new.active is distinct from old.active or new.name is distinct from old.name))) then
      raise exception 'only the owner changes an agent';
    end if;
    if tg_op = 'DELETE' and old.role = 'custom' then raise exception 'only the owner removes an agent'; end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger actors_owner_guard before insert or update or delete on actors for each row execute function actors_owner_guard();
