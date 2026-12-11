# Zion feed: findings and proposed read path (not built)

Looked at 2026-12-11. Schema and function definitions only; no client rows were read.

## What the Zion CRM already has

- `next_steps(p_scope, p_person, p_client)`: "What needs doing, for one client, one person, the board or the whole practice." Scope `owner` is the what's-next engine the build brief names as the Zion feed.
- `chase_invoices(p_today)`: the CRM's own invoice chasing, with `chase_sent` counting nudges so one is "sent twice and never a third time".
- Warrants: `warrant_documents`, `warrant_pages`, `warrant_lines`, `payments`, and `warrants_not_accounted_for()`.
- Its own Microsoft mailbox connections, mail log and mail templates.

## What that means for the Command Board

1. The Zion watcher should read `next_steps('owner')` and nothing else. It must not re-derive "unpaid for 14 days" itself: that rule lives in the CRM.
2. The warrants rule check should ask the CRM's payments and warrant lines, not read the OneDrive folder a second way.
3. A follow-up the board sends is invisible to `chase_sent`, so the CRM could chase the same invoice again. Either the board hands approved text to the CRM to send, or the board records its send in the CRM. Both need write access to the CRM, which the brief lists as a stop reason. Open decision for Francis.
4. On 2026-12-11 `invoices`, `payments`, `warrant_pages` and `warrant_lines` held no rows. Until billing is entered in the CRM, there is no real authorization for the Phase 2 end-to-end test to run on from this feed.

## Proposed read path, for approval

- In the Zion CRM database: one read-only role that can execute a wrapper returning only `client_id`, `when`, `what`, `kind`, `action_href`, `severity` from `next_steps('owner')`. No table grants.
- In the Command Board: the watcher calls it on a schedule, writes one work item per row with `payload_ref` = `action_href` and an idempotency key of `kind` + `client_id` + day. The `what` text is checked for names before anything is stored; if it carries a client name the title is the `kind` only.
- Needs: Francis's yes to the role (a change in the CRM database), its connection string in Vercel, and the signed policy amendment.

## Decisions, 2026-12-11

1. The CRM keeps sending and counting Zion follow-ups. The board prepares and approves the text; it does not send Zion mail. How approved text reaches the CRM is not built.
2. Payment truth today is `Warrant Index.xlsx` in OneDrive `Office/Zion Healing/_Warrants`, sheet "Line items", keyed by authorization number. `lib/warrants.ts` checks against it and fails when the index is older than the newest PDF in the folder.
3. Read-only door created in the Zion CRM database: role `command_board_reader` (cannot log in until the owner sets a password), schema `command_board`, function `command_board.zion_next_steps()`. The role can run that function and nothing else. The same SQL belongs in the CRM repository's migrations so the two do not drift:

```sql
create role command_board_reader nologin noinherit connection limit 3;
alter role command_board_reader set default_transaction_read_only = on;
alter role command_board_reader set statement_timeout = '15s';
create schema if not exists command_board;
revoke all on schema command_board from public;
grant usage on schema command_board to command_board_reader;
create or replace function command_board.zion_next_steps()
returns table (client_id uuid, "when" timestamptz, kind text, action_href text, severity integer, what text)
language sql stable security definer set search_path = public, pg_temp as $$
  select n.client_id, n."when", n.kind, n.action_href, n.severity, n.what from public.next_steps('owner', null, null) n
$$;
revoke all on function command_board.zion_next_steps() from public;
grant execute on function command_board.zion_next_steps() to command_board_reader;
```

## Update, 2026-12-11 midday

- Decision changed: the board may send Zion billing follow-ups itself, and each send is recorded in the CRM.
- Correction: the CRM's `chase_invoices` nudges staff inside the CRM; it does not email USOR. `chase_sent` only counts referral nudges and ending chases. There is no CRM counter of USOR payment follow-ups for the board to collide with.
- The CRM role is now `command_board_agent` (was `command_board_reader`), still unable to log in. It can run two functions and nothing else:
  - `command_board.zion_next_steps()`: read the owner's what's-next list.
  - `command_board.record_followup(authorization, to, sent_at, key)`: add one contact-log line ("Email sent", Outbound) on the client that owns the authorization. A repeat of the same key adds nothing. Tested in a rolled-back transaction.
- Finding: `invoices`, `payments` and the warrant tables are empty, but `authorizations` carries `submitted_on`, `paid_on`, `paid_amount` and `warrant`. On 2026-12-11, 150 authorizations were marked paid, the latest on 2026-12-03, which is newer than `Warrant Index.xlsx` (2026-11-05). The warrants rule should also ask the CRM whether an authorization is marked paid. Needs a third read function and the role's password.

```sql
alter role command_board_reader rename to command_board_agent;
alter role command_board_agent reset default_transaction_read_only;
-- then command_board.record_followup as created on 2026-12-11 (see the CRM database for the body)
```

## 11 Dec 2026: payment status door, and the board's connection

Third function in the CRM, read-only, numbers and dates only:
`command_board.payment_status(p_numbers text[])` returns the latest paid-on date across all authorizations and,
for each number asked (20 at most), how many billing lines exist, how many are paid, and the last paid and
submitted dates. Execute is granted to `command_board_agent` only.

The board signs in as `command_board_agent` through Supabase's shared pooler (port 6543). The password is in
Vercel as `ZION_CRM_DB_PASSWORD`. The connection is encrypted; the pooler's certificate is not verified.

The warrants rule now asks both the warrant index and the CRM. Either showing a payment stops the follow-up.
A stale index no longer blocks by itself: the CRM may stand in when it knows the authorization and its own
payment record reaches to within a week of the newest warrant file.
