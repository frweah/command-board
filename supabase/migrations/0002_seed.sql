-- Reference data and tenant 1.
insert into statuses (key, sort, grp) values
 ('Ingested',1,'with_agents'),('Queued',2,'with_agents'),('In Progress',3,'with_agents'),
 ('Pending Review',4,'in_review'),('Needs Revision',5,'in_review'),
 ('Approved',6,'cleared'),('Completed',7,'cleared'),('Escalated to Founder',8,'needs_you');

insert into status_transitions (from_status, to_status) values
 ('Ingested','Queued'),('Ingested','Escalated to Founder'),
 ('Queued','In Progress'),
 ('In Progress','Pending Review'),
 ('Pending Review','Needs Revision'),('Pending Review','Approved'),('Pending Review','Completed'),('Pending Review','Escalated to Founder'),
 ('Needs Revision','In Progress'),('Needs Revision','Escalated to Founder'),
 ('Escalated to Founder','Approved'),('Escalated to Founder','Completed'),('Escalated to Founder','Needs Revision'),
 ('Approved','Completed');

with t as (insert into tenants (name) values ('Francis Weah') returning id)
, m as (insert into members (tenant_id, email, role) select id, e, 'owner' from t, unnest(array['frweah@gmail.com','francis@weahagency.com']) e)
, s as (insert into tenant_settings (tenant_id) select id from t)
, e as (insert into entities (tenant_id, key, label, color, sort) select t.id, v.k, v.k, v.c, v.s from t,
   (values ('Zion Voc Rehab','#067647',1),('Personal Care','#0E7090',2),('Insurance','#B42318',3),('Mortgage','#175CD3',4),
           ('Tax','#B54708',5),('Executive','#344054',6),('Other','#6941C6',7)) v(k,c,s))
, a as (insert into actors (tenant_id, name, kind, role) select t.id, v.n, v.k, v.r from t,
   (values ('You','person','owner'),('Triage agent','agent','triage'),('Execution agent','agent','executor'),
           ('Zion specialist agent','agent','executor'),('Axiom specialist agent','agent','executor'),
           ('Chief-of-Staff agent','agent','chief_of_staff'),('Reviewer agent','agent','reviewer'),('Dispatch','agent','dispatch'),
           ('Zion watcher','agent','watcher'),('Insurance watcher','agent','watcher'),('Mortgage watcher','agent','watcher'),
           ('Tax watcher','agent','watcher'),('Personal Care watcher','agent','watcher')) v(n,k,r))
, f as (insert into feeds (tenant_id, name) select t.id, n from t,
   unnest(array['Zion CRM','SuiteDash (Axiom)','Outlook mail','Outlook calendar','Google Calendar']) n)
insert into rule_checks (tenant_id, entity, rule_key, description, severity) select t.id, v.e, v.k, v.d, v.s from t,
 (values
  ('Zion Voc Rehab','zion_sender','The sending address is on zionvocrehab.com','block'),
  ('Zion Voc Rehab','warrants_check','Before any USOR payment follow-up, the warrants record shows no payment for each authorization named','block'),
  ('Zion Voc Rehab','counselor_copied','The counselor is copied on billing-office mail','flag'),
  ('Mortgage','no_rate_terms','No rate, payment, term or eligibility statement in an agent draft','block'),
  ('Mortgage','nmls_disclosure','The NMLS and sponsor disclosure line is present','block'),
  ('Insurance','licensed_signoff','No quote or coverage statement goes out before licensed sign-off','block'),
  ('Insurance','no_card_numbers','No card number in any message','block'),
  ('Insurance','report_consent','Report consent is logged before a driver or claims report is ordered','flag'),
  ('Tax','no_ssn_return_data','No Social Security number or return data in a work item or message','block'),
  ('Tax','consent_covers_use','The client''s consent covers the use the message makes of their tax information','block'),
  ('Personal Care','no_health_detail','No client health detail in the item','block'),
  ('All','texting_hours','Client texts go out only inside the allowed texting hours','block'),
  ('All','channel_consent','The recipient has consented to the channel used','block'),
  ('All','no_verify_marker','A draft that still contains a [VERIFY: ...] marker cannot be dispatched','block')
 ) v(e,k,d,s);
