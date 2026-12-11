-- Lets the server mark a feed live or not connected after a read, as the signed-in member. Members cannot edit feeds directly.
create or replace function feed_synced(p_name text, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update feeds f set status = case when p_ok then 'live' else 'not connected' end,
                     last_synced_at = case when p_ok then now() else f.last_synced_at end
   where f.name = p_name and is_member(f.tenant_id);
end $$;
revoke execute on function feed_synced(text, boolean) from anon, public;
grant execute on function feed_synced(text, boolean) to authenticated;
