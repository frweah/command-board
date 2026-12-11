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
