-- Phase 7: a second customer is created by one call, run by the operator from the database, never from the app.
-- It makes the tenant, its owner, settings, entities, the standard agents, feeds and the rules that apply to everyone.
create or replace function create_tenant(p_name text, p_owner_email text, p_entities text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid; e text; i int := 0; owner_email text := lower(btrim(p_owner_email));
begin
  if btrim(coalesce(p_name, '')) = '' then raise exception 'a tenant needs a name'; end if;
  if owner_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'that is not an email address'; end if;
  if exists (select 1 from members where lower(email) = owner_email) then
    raise exception 'that address already belongs to a board: one board per sign-in for now';
  end if;
  insert into tenants (name) values (btrim(p_name)) returning id into t;
  insert into members (tenant_id, email, role) values (t, owner_email, 'owner');
  insert into tenant_settings (tenant_id) values (t);
  foreach e in array (coalesce(p_entities, '{}') || array['Executive','Other']) loop
    i := i + 1;
    insert into entities (tenant_id, key, label, color, sort) values (t, e, e, '#344054', i) on conflict do nothing;
  end loop;
  insert into actors (tenant_id, name, kind, role) values
    (t, 'You', 'person', 'owner'), (t, 'Triage agent', 'agent', 'triage'), (t, 'Execution agent', 'agent', 'executor'),
    (t, 'Chief-of-Staff agent', 'agent', 'chief_of_staff'), (t, 'Reviewer agent', 'agent', 'reviewer'), (t, 'Dispatch', 'agent', 'dispatch');
  insert into feeds (tenant_id, name) values (t, 'Outlook mail'), (t, 'Outlook calendar'), (t, 'Google Calendar');
  insert into rule_checks (tenant_id, entity, rule_key, description, severity) values
    (t, 'All', 'texting_hours', 'Client texts go out only inside the allowed texting hours', 'block'),
    (t, 'All', 'channel_consent', 'The recipient has consented to the channel used', 'block'),
    (t, 'All', 'no_verify_marker', 'A draft that still contains a [VERIFY: ...] marker cannot be dispatched', 'block');
  return t;
end $$;
revoke execute on function create_tenant(text, text, text[]) from anon, authenticated, public;
