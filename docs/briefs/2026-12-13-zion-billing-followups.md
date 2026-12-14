# Zion billing follow-ups

Written 13 December 2026. Not built. The forward plan lives here, not in a conversation.

## Why

Zion is the only business on the board with a real source of truth wired up, and the only
one the board can both read and write. Everything needed to chase an unpaid USOR
authorization already exists and nothing assembles it:

- `command_board.zion_next_steps()` — the owner's what's-next list, read every day by the
  Zion work list routine. Its billing rows carry an `action_href` under `/billing/`.
- `command_board.payment_status(text[])` — whether the CRM marks an authorization paid.
- `command_board.record_followup(authorization, to, sent_at, key)` — writes one contact-log
  line back to the client. Idempotent on `key`.
- `Warrant Index.xlsx` in OneDrive `Office/Zion Healing/_Warrants`, read through Graph.
- The warrants rule, which blocks a payment follow-up when either source shows a payment.
- A live standing template, Payment follow-up to a USOR counselor.

The board therefore has the parts to find an unpaid authorization, draft the chase, refuse to
send it if it was in fact paid, send it, and record that it was sent. No routine raises the
work, so none of it runs.

## Settled, 13 December 2026

The owner showed the CRM's Billing overview. The open question below is answered and the
answer changes the build.

- **Authorization numbers are present and in the right shape.** The Waiting on USOR list
  shows them per row, e.g. `V1037893`, sent 2026-10-16. `lib/warrants.ts` matches
  `/\bV\d{6,7}\b/gi`, which reads that number correctly, so the warrants rule works on this
  data unchanged.
- **The chase list already exists as a concept and nowhere the board can read it.** "Waiting
  on USOR" is assembled in the CRM's own billing page from invoice rows joined to
  authorizations. It is page code, not a view and not a function, so `zion_next_steps()` does
  not carry it and no grant can reach it.
- **The recipient is reachable.** The CRM has a `counselors` table with `counselor_email`,
  so a follow-up can be addressed without the board guessing.

So the missing piece is exactly one thing: a fourth function in the `command_board` schema
returning the Waiting-on-USOR rows — authorization number, invoice number, sent date, days
waiting, amount owed, counselor email — with execute granted to `command_board_agent` and no
table grants. It is a change in the Zion CRM database, applied there by hand, before any
board code that calls it goes live.

## A caution about the size of the prize

On the day of the screenshot the Waiting on USOR list held one invoice. Invoiced this month
was $0.00, to bill $0.00, nothing delivered was waiting for an invoice, and 34 live
authorizations had had no service that month.

An automated chaser earns its keep against a queue. Against one invoice it is worth building
for what it prevents later, not for what it collects now. The larger number on that screen is
the 34, and whatever explains it is an operations question, not a board feature.

## The open question that decides the build

A follow-up has to name its authorization numbers, because the warrants rule reads the
numbers out of the draft and asks both sources about each one. It is not established that
the numbers appear in the feed rows at all: `action_href` carries a client or authorization
id, and `what` carries staff-written text. If the numbers are not in the feed, the routine
needs a fourth CRM function to fetch them for a client, which is a change in the CRM
database and the agent role's grants.

This cannot be settled from the repository. `next_steps` is assembled across several
migrations and the database is the authority on its own state, not the migration. It needs
one read of the live feed.

## The risk that decides the first run

All five standing templates were turned on on 13 December, Payment follow-up among them, and
none has ever carried a draft end to end. A billing routine shipped against a live template
means the first thing a brand-new routine ever produces could reach a USOR counselor with
nobody looking at it.

The warrants rule still blocks a follow-up on anything either source shows as paid, so the
dangerous case is narrow — a genuinely unpaid authorization, chased with wording nobody has
read. That is not a disaster. It is still not how a first run should go.

Proposed: the routine raises to the owner for its first week regardless of the template, and
the template takes over once he has seen a few go out correctly.

## Steps

1. Read the live billing rows once and record their shape here — whether an authorization
   number is present, and under which field. Done, 13 December 2026: see Settled above.
2. Add `command_board.waiting_on_usor()` to the Zion CRM and grant execute to
   `command_board_agent`. Done, 13 December 2026, migration
   `command_board_reads_waiting_on_usor`. Returns authorization number, invoice number,
   submitted date, days waiting, owed, sent_to, counselor email and name. No client name and
   no client id.
3. Raise one item per unpaid authorization, idempotent on authorization and day, handed to
   the Zion specialist agent under category Payment follow-up. Done, commit 9406d1c. The
   routine is "USOR payment chases", weekly, feed `usor_waiting`, threshold
   `CHASE_AFTER_DAYS` = 30. Two board constraints were widened to allow it: the feed must be
   a known value, and a feed may only attach to the business whose records it reads.
4. Hold the first week on the owner's desk, then let the standing template carry it. Done by
   construction, and the worry behind it was wrong. Items are raised at tier 3, which the
   reviewer branch always sends to the owner whatever templates are live. More to the point,
   a standing approval only moves an item to Approved - it does not send. `/api/send` takes
   `member(req)` with no scheduler allowance, so no scheduled run can send mail at all.
5. Record every send through `record_followup` so the CRM shows the chase. Not done.

No client data and no colleague is named in this file. A desk is named by the rule that finds
it, never by the person sitting at it.
