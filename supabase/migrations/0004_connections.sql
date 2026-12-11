-- Outside connections the server uses. secret_enc is ciphertext: the key exists only on the server.
create table connections (
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  account text not null default '',
  secret_enc text not null,
  scopes text not null default '',
  updated_at timestamptz not null default now(),
  primary key (tenant_id, name)
);
alter table connections enable row level security;
create policy connections_all on connections for all to authenticated using (is_member(tenant_id)) with check (is_member(tenant_id));
revoke all on connections from anon;
