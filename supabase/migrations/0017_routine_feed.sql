-- 0017: a routine may name a feed. When it does, the agent is given that feed's rows, read live at the moment it
-- works and never stored on the item. The first feed is the Zion CRM's own what-is-next list.
alter table routines add column feed text check (feed in ('zion_next_steps'));
-- A feed belongs to its business: the Zion list can only be attached to a Zion Voc Rehab routine.
alter table routines add constraint routines_feed_entity check (feed is null or (feed = 'zion_next_steps' and entity = 'Zion Voc Rehab'));
