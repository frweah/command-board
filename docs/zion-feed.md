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
