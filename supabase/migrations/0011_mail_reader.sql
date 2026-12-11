-- 0011: the mail reader. Off by default; the owner switches on the agency mailboxes and the Zion mailboxes separately.
alter table tenant_settings add column mail_reader text[] not null default '{}';
alter table tenant_settings add constraint mail_reader_groups check (mail_reader <@ array['agency','zion']);
