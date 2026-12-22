# What is left on the command center

Written 22 December 2026 from the live database, not from memory.

## Where it stands

274 items, 152 of them raised in the last six days. **109 are waiting on the owner.** The
board has closed **nothing** on its own, ever.

Of the 110 items reviewed in those six days:

| verdict | count | what it means |
|---|---|---|
| blocked | 58 | a redraft cannot fix it; straight to him |
| pass, needs_owner true | 27 | reviewer judged every single one as his |
| needs_revision | 23 | sent back once |
| pass, no judgement | 2 | field missing; fails closed to him |

The `needs_owner` gate now works mechanically — the reviewer returns the field and the
decision is recorded. It has still never once said false.

## The one thing underneath most of it

The blocked items say the same sentence in different words:

- "an authorized team member with access to the internal insurance queue must check…"
- "an internal staff member with Weah Agency CRM access should open the task record…"
- "an authorized Zion CRM user must verify the recipient, open steps, deadline…"
- "a Zion Voc Rehab staff member with case-record access should check whether V1049603 is
  already logged…"

**The agents can read the mail, but not the systems the mail is about.** A notification
arrives saying a CRM task is overdue, and the board has no way to open that task. So the
only honest thing an agent can write is "somebody with access should look".

The context fetcher has four branches: a source email, the Zion work list, the board
snapshot, the mail digest. That is the whole world an agent can see. The agency CRM has no
branch at all. The Zion CRM has no lookup by client or authorization. Attachments are never
read, so the DSPD notices and every scanned document are invisible.

This also explains the reviewer. Its criteria end with "if you are unsure, needs_owner is
true", and an agent that cannot check anything is unsure about everything.

## What is left, in the order that would change the most

1. **Let agents read the systems their mail is about.** Zion CRM lookup by client and by
   authorization number; the agency CRM, which has none; the document queue. This is the 58.
2. **Read attachments.** Mail sync takes the body only. The DSPD notices and the scanned
   documents carry their substance in attachments, which is why those 16 stall.
3. **Retune the reviewer once 1 and 2 land.** Not before: tightening the criteria while the
   agents are still blind would only make them close things they could not check.
4. **The DSPD referral SOP.** Still not written. Seventeen notices for services Zion is
   certified for and delivering to nobody, each with a response deadline. The judgement is
   his - which services, which counties, what capacity - and no agent can supply it.
5. **Drain the 109.** They were reviewed under earlier rules and will not re-run.

## Small, dead or cosmetic

- Five watchers are active and the watches table is empty. A cron fires at them every
  fifteen minutes for nothing. Use them or delete them.
- The SuiteDash feed row has no code behind it anywhere in this repository.
- Twenty custom agents are switched off, with briefs and no feed. Switching one on changes
  nothing until it has a source.
- Status pills still carry the old palette, so Approved is green beside a teal Approve
  button. A few stray greys from before the design system remain.
