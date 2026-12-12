# Build log

## 2026-12-10, Phase 1 foundation

Built
- Database: 13 tables with row-level security, tenant ID on every tenant table, append-only audit log,
  status moves enforced by trigger, tier 3 approval requires a person, send-back requires a note,
  unique idempotency key per tenant. Seeded tenant 1, 7 entities, 13 actors, 14 rule checks, 5 feeds.
- App: sign-in, summary cards as filters, Executive Day, Needs you, Board (pipeline and table),
  Activity log, Settings (kill switch, feeds, rule checks), pinned details panel with editable draft,
  assign, move by hand, required reason on send back, capture box.

Verified in the database (transactions rolled back)
- Ingested to Completed is refused. Tier 3 auto-approval is refused. Send back without a note is refused.
- Update and delete on agent_audit_log are refused. Duplicate idempotency key is refused.
- A member sees their tenant; a signed-in stranger sees nothing and cannot insert.

Not done in Phase 1
- No git repository yet: the session could not create one. Deployed to Vercel from files.
- Microsoft sign-in is wired in the app but not switched on in Supabase. Email and password works meanwhile.
- Import of open tasks from Command Center.xlsx: the file was not reachable from this session.
- Phone push notifications (Phase 2). Batch approve and standing approvals (Phase 4).
- The interface has not been clicked through with a signed-in user.

## 2026-12-11 Phase 2, part 1: agent chain

- Model: Azure OpenAI `gpt-6.2-sol`, deployment `command-board`, Data Zone Standard (US). Server reads three AZURE_OPENAI_* settings.
- Migration `0003_agents.sql`: `plan` on work items, `tier_floors`, `model_usage`, `agent_step`, `record_usage`. The guard keeps every Phase 1 rule and adds: kill switch stops agent writes, agents cannot lower a tier or go under the floor, agents cannot clear an item with a failed blocking check, two agent revision rounds at most.
- `lib/agents.ts` runs triage, execution, coded rule checks (`lib/rules.ts`) and reviewer, using the prompts in `lib/prompts.ts` (brief, Agent prompts tab, v1).
- Runs as the signed-in member through `/api/agents/run`, started by the open board. There is no unattended run yet: that needs a server-side database key and a schedule.
- No linked record is fetched yet (`context` is empty) and nothing is sent. Rules that need a mailbox, the warrants folder or consent records are recorded as failed with the reason, so those items go to Francis.
- Captured items keep tier 3, so every one returns to Francis after review. Lowering that is a Phase 4 decision.
- Known gap: `agent_step` can be called by any signed-in member. Agents hold fewer powers than people, so it grants nothing extra, but the log would name the agent. Restrict it to the server key when one exists.
- Database test (rolled back): 10 of 10 guard checks passed. Live test: one made-up Zion billing item went capture, triage, draft, review, revision, review, Needs you, with 5 model calls.

## 2026-12-11 Phase 2, part 2

- Home-screen install (manifest and icons).
- Warrants rule is real code (`lib/warrants.ts`), tested on made-up rows: not connected, no number named, unpaid, paid, part-paid and stale index.
- Microsoft connection (`lib/graph.ts`, `/api/ms/*`, `/ms-callback`, table `connections`): read-only scopes, refresh token encrypted with a key derived from MS_CLIENT_SECRET. Encryption and state signing tested; the Microsoft round trip is untested until MS_CLIENT_SECRET is in Vercel and `/ms-callback` is a redirect address on the Entra app.
- Zion feed decisions and the CRM read-only door: see `docs/zion-feed.md`. The watcher itself is not built.

## 2026-12-11 Phase 3, part 1: Executive Day schedule

- Google Calendar connection (`lib/google.ts`, `/api/google/*`, `/google-callback`): read-only, main calendar, refresh token encrypted with a key derived from GOOGLE_CLIENT_SECRET.
- `/api/day` reads today's events from Google and, once connected, Outlook. Events are shown and never stored. Overlapping timed events are marked as conflicts. Day window and conflict logic tested, including the daylight-saving day.
- Sign-off list sorted oldest first with aging labels from the 2 hour, 4 hour and 1 day settings.
- Not built: Chief-of-Staff agent on mail, calendar conflicts as work items, notifications.

## 2026-12-11 Phase 3 part 2 and Phase 4 part 1

- `agent_ingest` (migration 0006): an agent adds an item with an idempotency key; a repeat adds nothing. NOT YET TESTED in the database: the test run was waiting on a confirmation prompt that got no answer.
- `/api/day` reads seven days and raises one Executive item per calendar clash, straight to Needs you. The item holds times and a pointer, never event titles. A clash that is later fixed on the calendar leaves its item behind to be completed by hand.
- Batch approve on Needs you; an item with a failed blocking check has no one-tap approve.
- Standing approvals: Settings card to approve and revoke templates. A tier 2 draft clears only on an exact template match (`lib/standing.ts`, 10 cases tested). Before this, the reviewer step matched on entity and category alone; no standing approval existed, so nothing cleared that way.
- A placeholder takes at most 40 characters on one line with no sentence break. It cannot judge what a short value says.
- Not built: promotion proposals after 20 unedited approvals, delegates, "Sent under standing approval" view (needs dispatch).

## 2026-12-11 Phase 4, part 2: delegates and suggestions

- `agent_ingest` tested (rolled back): ingest and escalate, repeat key, person as agent, missing key, floor, kill switch.
- Migration 0007: delegates and staff (`member_add`, `member_remove`, owner only, logged). The guard now also requires the owner or a delegate to approve a tier 3 item or lower a tier. Settings, the kill switch, standing approvals and new connections are owner only.
- Outside messages have a floor of tier 2 (was 3), so a standing approval can apply; Zion "Billing follow-up" is pinned at tier 3. A tier 2 item with no exact template match still goes to the owner.
- `promotion_candidates()`: suggests a template after `promote_after` (20) unedited approvals of the same entity and category.
- Database test, rolled back: 18 checks, all as expected.

## 2026-12-11 Phase 6 and Phase 7 checks

- Sensitive-data rules read the item's own words as well as the draft. Phase 6 acceptance test passed live on a made-up item: health wording in a Personal Care item failed the blocking check and the item went to Needs you.
- Pre-model check (`neverToModel`): an item with what looks like a Social Security number or card number is never sent to a model; health wording likewise once an item is filed under an entity with the health rule. Known limit: a captured item is not filed under an entity until triage, so health wording in a freshly captured item is seen by the triage model once.
- `create_tenant(name, owner_email, entities)` (migration 0008): operator-only. Cross-tenant test, rolled back: a second tenant saw 0 rows of tenant 1 across 14 tables and could not update, insert into, step, or pause tenant 1; tenant 1 saw nothing of tenant 2. Tested at the database policy level, not through a second signed-in browser.
- One board per sign-in address for now: the app and `agent_ingest` take the member's first tenant.

## 2026-12-11 Microsoft connected; mail read, write and send

- Agency account connected (francis@weahagency.com). Warrants check ran on the real index: 156 lines read, refused as stale (index 2026-11-05, newest PDF Dec 3). On-demand check added in Settings.
- Owner decision: the board should be able to read, write and send mail, for the agency and for Zion Voc Rehab. Entra app now has Mail.ReadWrite, Mail.ReadWrite.Shared and Files.Read configured, 13 permissions, admin consent granted.
- Two connections: `microsoft` (agency) and `microsoft-zion`. A Zion connection only accepts a zionvocrehab.com account and the agency one refuses it, so Zion mail cannot go out from the agency address.
- No sending code exists yet. Earlier decision still stands until changed: the Zion CRM sends and counts billing chases.

## 11 Dec 2026: sending

- Migration 0009: `tenant_settings.sending_enabled` (off by default) and `sending_tested`; table `dispatches`;
  `dispatch_begin` and `dispatch_end`. The database refuses a send unless the switch is on, the kill switch is off,
  the item is Approved and marked outside, the sender is the owner or a delegate, and that mailbox connection has
  passed a test to the owner. One send per item, enforced by a unique index.
- `lib/send.ts` is the only file that sends. Entity to mailbox is fixed in code; Zion mail leaves only from
  zionvocrehab.com and nothing else may use that connection. Personal Care and Other have no sending mailbox yet.
- `/api/send` re-runs the rules on the final subject and body with the payment record read fresh. Seven rules stop
  a send outright: verify marker, card number, SSN, rate terms, health wording, NMLS line, warrants.
- A Zion payment follow-up is recorded in the CRM contact log after it is sent, one line per authorization.
- Tested: 12 database cases in a rolled-back transaction, 11 sender cases, 12 warrants cases.
- Known limits: a send that Microsoft accepts but the board fails to record stays "unfinished" and blocks a
  second send until someone checks the Sent folder. `dispatch_end` trusts the caller's word that it sent.
- Sending addresses set by Francis, 11 Dec: Personal Care from info@zionpersonalcareagency.com; Insurance, Mortgage and
  Tax from contact@axfpro.com; Executive from his own agency address; Zion unchanged. Migration 0010: a test now
  proves one address, so each shared mailbox is proven before use.

## 11 Dec 2026: mail reader

- Migration 0011: `tenant_settings.mail_reader` (groups `agency`, `zion`), off by default, owner only.
- `/api/mail/sync` lists unread Focused-inbox mail from the last two days in each enabled mailbox and ingests one
  item per message (sender, subject line, pointer). Automated senders are skipped. 10 new items per run at most.
  The board calls it every five minutes while open, and on demand. Nothing in a mailbox is changed.
- Agents read the source email live through the pointer at triage, drafting and review. It is scanned for SSNs,
  card numbers and (where the entity has the rule) health wording before any model sees it, and is never stored.
- An item that came from an email pre-fills the Send box with the sender's address and "Re:" for a person to confirm.
- PCA mailbox: Francis parked the decision on 11 Dec. info@zionpersonalcareagency.com is an unlicensed user
  account with no inbox; Personal Care sending stays unavailable until he decides.
- Known limits: the subject line and the triage summary are stored on the item, so some client detail can land
  there. A reply goes out as a new message, not threaded onto the original. Mail in other folders, or already
  read, is not picked up. The Zion group is switchable but policy version 2 forbids it until version 3 is adopted.

## 11 Dec 2026: Grok and Muse

- Francis chose Grok direct from xAI (live web and X search) and Meta's Muse for marketing. Keys are in Vercel as
  `XAI_API_KEY` and `META_API_KEY`. `lib/providers.ts` holds both callers; `/api/providers-check` tests them.
- Two new agents: Research agent (role `researcher`, runs on Grok with search, appends its sources to the draft) and
  Marketing agent (role `marketer`, runs on Muse). Triage is shown both with a one-line description.
- Marketing copy gets a Grok fact-check before review, stored as rule result `grok_fact_check`. A failed check is
  sent back for a redraft; a check that cannot run goes to a person.
- Zion Voc Rehab and Personal Care items stay on the Azure model whichever agent holds them.
- An outside model that refuses (billing, bad key) escalates the item with the reason instead of retrying.
- Spend: outside-model tokens are recorded at their Azure-equivalent weight so the one daily cap covers all three.
  xAI's per-search charges are not counted.
- First check: Grok answered with a live source; zero data retention reported off. Muse key valid but Meta
  returned a billing error. Image generation (muse-image-1.0) and transcription are not built yet.
- Meta parked by Francis on 11 Dec (billing on the developer team unresolved; he also bought a Muse Code
  subscription by mistake, his to cancel). Marketing agent now writes on the Azure model; `MARKETING_MODEL=muse`
  moves it back. Grok's fact-check runs on all marketing copy either way.
- Migration 0012 and `/api/watch/run`: a watch list in Settings. Each topic is looked into by Grok with live
  search on its own schedule (hourly to weekly), two topics per run, every fifteen minutes while the board is
  open. An item is raised in Needs you only when something is new, at most one per topic per day. Zion Voc Rehab
  and Personal Care topics are refused.
- Fix, 11 Dec: a Grok research step with live search takes over a minute, and the redraft was cut off by the
  120-second run limit, leaving the item In Progress with nothing retrying it. Run limit raised to 300 seconds,
  no new step starts after 60 seconds, the board now notices an agent-held item stuck In Progress, and after two
  failed recoveries the item goes to a person (migration 0013, `agent_note`).
- Cost note: Grok with search uses far more input tokens than the Azure model. One day of testing came to about
  $1.56 against the $5 cap.
- 11 Dec, at Francis's instruction: informational mail closes without a draft. New status "Filed" (migration 0014)
  and triage prompt version 2 (`no_action_needed`). Only an incoming email can be filed by an agent, only straight
  from triage; only a person reopens one. The tier 3 rules for Approved and Completed are unchanged.
  Tested in a rolled-back transaction: 5 of 5.
- He will update the Zion data-handling policy later, with other changes; the Zion mail reader stays on meanwhile
  by his decision.
- 11 Dec: owner-defined agents (migration 0015). `actors` gains `instructions`, `home_entity`, `engine`; role
  `custom`; only the owner writes them. Triage is shown each active custom agent with the start of its brief; the
  brief is appended to the drafting prompt and never overrides its rules. Settings has a "Your agents" card and a
  way to add a business or area.
- Francis listed 26 agents he runs in Grok. Three map to agents that already exist (Marketing, Axiom specialist,
  Zion specialist). The other 23 were added switched off, each with a draft brief written from its name alone, to
  be replaced with his real Grok instructions. Entities added: Wasatch Sports Academy, Books.
- Cheaper Grok: watches and fact-checks run on grok-4.3 (`XAI_LIGHT_MODEL`); research stays on grok-4.7.
  xAI rate corrected to $2/$6 per million tokens. Zero data retention confirmed on.
- 11 Dec: Francis signed in to grok.com in the browser pane and asked for his bots' instructions to be copied.
  Read 28 bot profiles (read-only; each profile editor was opened and closed without saving). 26 briefs copied
  verbatim into `actors.instructions`, each followed by its Grok routine names and a note on what the board lacks
  (file workspace, schedules, connectors, agent-to-agent messages). All custom agents remain switched off.
  - "African Fables" had an empty profile in Grok: its board agent keeps a draft brief.
  - "Research Assistant" corresponds to the board's Research agent and was not overwritten.
  - "Corrections Workplace English" was not on his list and was added, off.
  - Marketing, Axiom specialist and Zion specialist now hold their Grok briefs, but the code applies briefs only
    to custom agents, so those three briefs are stored and not in effect.
  - Stale details inside the copied briefs, left as written: axiomfinancialpro.com, zionrehabcenter.com,
    zionpcagency.com, 385-503-2324.
- 11 Dec, at Francis's instruction: Admin, CEO and Job search agents switched on; the Grok briefs for Marketing,
  Axiom specialist and Zion specialist put into effect (briefs now apply to any active agent that has one); briefs
  corrected to axfpro.com, contact@axfpro.com, zionvocrehab.com, zionpersonalcareagency.com and (385) 525-7821.
- Migration 0016 and `/api/routines/run`: routines. A routine raises an item on a schedule and hands it straight
  to its agent at tier 3. The board raises due routines every ten minutes while open. Seeded: Job search weekly
  shortlist. Not yet possible: running with the board closed (needs a server-side key and a scheduler).

## 11 Dec 2026, evening: Grok time limit, spend cap, Zion work list routine

- Grok requests may now run 270 s (was 170 s): the first job shortlist was cut off at 171 s. The agent is told its time limit.
- Daily spend cap raised from $5 to $15 at the owner's instruction.
- Migration 0017: a routine may name a feed. `zion_next_steps` gives the Zion specialist the CRM's own what-is-next
  list (`command_board.zion_next_steps()`), read live at each step and never stored on the item. `lib/zionfeed.ts`
  drops the hand-typed wording of tasks and counselor follow-ups, so a name typed into a task title cannot reach the
  model or the draft; a client is only ever a link into the CRM. The feed can only be attached to a Zion Voc Rehab
  routine, which runs on Azure only. Nothing was changed in the CRM database.
- Seeded routine "Zion work list" (Zion specialist agent, every 24 h).
- Not in the feed: which staff member each row belongs to. The CRM has it (`who`); the board's door does not return it.
- Unattended runs (built, off until the owner finishes setup): `vercel.json` schedules mail, routines, watches and
  the agent chain. A scheduled call carries `CRON_SECRET` and signs in as the runner account
  (`BOARD_RUNNER_EMAIL` / `BOARD_RUNNER_PASSWORD`), an ordinary delegate member, so row-level security and every
  guard apply unchanged. No database function or guard was altered and no service key is used. `/api/send` refuses
  the scheduler: nothing is sent without a person. Stuck-item recovery now waits 330 s (a Grok call may take 270 s).
- Migration 0018: per-call spending. `model_calls` records the real tokens, real dollars, which item, which agent,
  what kind of work and which model for every model call; `record_call` writes it and keeps the Azure-equivalent
  daily total that the spend cap reads, so the cap is unchanged. `spend_board(days)` returns the window's totals by
  day, agent, kind of work, model and item. New Spending card in Settings, and each item's own cost in its details.
- The runner's sign-in is cached for the life of the instance, so scheduled runs stop opening a session per call.
- Migration 0019: two more routine feeds, built in `lib/feeds.ts` and read live at the step.
  `board_snapshot` (CEO agent, Executive, daily) gives the board's own state: open work by business and status,
  what is waiting on the owner, what is stuck, what finished in seven days, routine and watch health, what the
  board can reach, and the week's spending by agent. `admin_digest` (Admin agent, Executive, twice daily) gives the
  mail items still open with their age and source, the mailboxes actually connected, how many were filed in the last
  24 hours, and the Outlook calendar for the next two days. A feed is pinned to its entity by a check constraint.
  Neither feed carries draft text; both tell the agent to report gaps rather than guess.
- Fixed on first run: `boardSnapshot` selected a `status` column that `connections` does not have, so the read
  failed and the first owner brief stated that no accounts were connected, which was false. The feed now reads
  name and account, the admin digest resolves each mailbox to its real address instead of saying "own inbox", and
  the spending line carries the time it was read, since the run itself adds to the total.
- Migrations 0020 and 0021: the five message templates and the trial record. The templates were taken from the
  owner's own sent mail (50 messages read across both mailboxes on 11 Dec 2026) and stored in
  `standing_approvals` with `approved_at` null, so each one clears nothing. A trigger keeps `work_items.agent_draft`
  as the agent last wrote it, and `lib/trials.ts` compares that against what the owner approved: a word-for-word
  approval lengthens the clean run, any edit resets it to zero. Reaching the threshold (20 by default, in
  `tenant_settings.trial_threshold`) only tells the owner it looks ready; nothing sends until he sets approved_at.
  Triage is given the template categories so an item that plainly fits one carries the exact category pair.
- Known blocker, for the owner: `tier_floors` holds Insurance, Mortgage and Tax at tier 3 for every category, and
  `tier_floor` takes the highest matching row, so an Axiom appointment confirmation can never clear at tier 2 as
  the floors stand. Letting it through means changing that function or that row, which is the owner's call.
- Migration 0022: a tier floor for Zion Voc Rehab / "Payment follow-up". The existing floor named only "Billing
  follow-up", which does not match the new template's category, so a payment chase would have sat at tier 2 and
  could have cleared on a template match. It now needs the owner, like the billing floor beside it.
- Migration 0023, approved by the owner: `tier_floor` now treats a row naming an exact category as more specific
  than a wildcard row for the same business, instead of taking the strictest of both. Nothing the owner has not
  named changes, because the wildcard row is still the fallback, and an outside message is still tier 2 at least.
  With it, one exemption: Tax / "Appointment confirmation" at tier 2. Checked before and after against 15
  scenarios; exactly one changed (Tax / Appointment confirmation, 3 to 2). Tax research, tax returns, quotes and
  plain Tax email stay at 3, Insurance and Mortgage appointment confirmations stay at 3, and Zion is untouched.
  Note for later: a row with a low tier on a licensed category would now override the wildcard, so these rows
  decide real exposure and are worth reading before any are added.
- The length ceiling, raised and made honest (11 Dec 2026). Model output limits were 6,000 tokens (Azure and
  Grok) and 4,000 (light Grok); they are now 32,000, 32,000 and 12,000. A cap costs nothing unless the model
  actually fills it, so raising it is free; only real output is billed. The stored draft went from 20,000 to
  150,000 characters. More important, a cut answer is no longer hidden: both callers now report whether the model
  stopped because it ran out of room (`finish_reason` for Azure and Muse, `incomplete_details.reason` for the xAI
  Responses API), and if it did, or if the answer was still too long to store whole, the item gets a failed
  `draft_incomplete` check that no redraft can clear, so it reaches the owner marked as a part rather than passing
  review as a finished answer. The real fix for genuinely long work is sectioned output, which is not built.
- Mailbox cleanup (11 Dec 2026), two steps and never one. `/api/mail/cleanup` with `{propose:true}` reads 30 days
  of the connected inboxes and raises ONE item in Needs you listing the mail it believes is junk; with `{item}` it
  moves exactly that approved list to Deleted Items, where Outlook keeps it recoverable. There is no permanent
  delete anywhere in the path, and the route refuses an item that is not Approved.
  `lib/cleanup.ts` decides junk by sender and subject pattern with no model involved, so it is deterministic and
  free. It returns three answers: junk (offered), ask (automated but touching money, access or a deadline — never
  offered, named for the owner instead) and keep (left alone). Unread mail, attachments and government senders are
  always kept. Checked against 21 real messages from the owner's inbox: 9 junk, 3 ask, 9 keep, with no unsafe call.
  The three held back were a card fraud alert and two Stripe notices, one of which reported a real domain failure —
  which is why a sender-pattern-only rule was rejected.
  Measured, not assumed: on that sample the junk share is about 43%, and about 25% once the board's own test
  messages are excluded, against the 90% the owner expected. The job-search noise that makes up much of it arrives
  at agency84115@outlook.com and the Gmail accounts, which the board does not read.
- Migration 0024 and `lib/projects.ts`: projects. One request becomes a parent item carrying a plan, and each step
  becomes an ordinary work item pointing back at it, handed to the agent the plan named and run through the same
  drafting, rule checks and review as anything else — so no guard is weakened to make this work. Steps run one at a
  time and each can be given what the earlier ones produced. Only the parent reaches the owner: the steps are
  internal (tier 1, never external), which is what keeps a project from multiplying his approvals. When every step
  is done an assembly pass merges them into the deliverable; the prompt forbids adding anything the steps did not
  produce and requires open questions and [VERIFY] markers to be carried forward. If any step escalates, the
  project stops there and says which step and why, rather than assembling a half answer. A parent only gets project
  handling while Ingested, Queued or In Progress, so once assembled it is an ordinary item and cannot be assembled
  twice. `agent_ingest` gained two optional fields (parent_item, step_no); nothing else about it changed.
  Known limit: steps inherit the parent's entity, so a project under Tax, Insurance or Mortgage has each step
  pinned to tier 3 by the floors and the owner will see every step. Correct, but noisier than it needs to be.
- Fixed on the first project run: the planner is given the roster as "Name (what it is for)" and copied the whole
  string back as the agent, so an exact-name check rejected every plan and the project escalated with no plan after
  two tries (0.7 cents, nothing lost but the attempt). It now resolves the name the way triage already does and
  stores the resolved name on the plan, so a plan is only rejected when a step names no agent that exists at all.
