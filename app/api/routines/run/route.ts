import { member } from '../../../../lib/member';
import { crmWaitingOnUsor, usorChaseContext } from '../../../../lib/crm';

// How long an invoice sits before the board chases it. State payments are slow; a chase at a fortnight is noise.
const CHASE_AFTER_DAYS = 30;

export const dynamic = 'force-dynamic';

// Raises the routines that are due. Each becomes one item handed straight to its agent, at tier 3 so the result
// comes to the owner. At most three per call; a routine is raised once per period. Pass {id} to raise one now.
export async function POST(req: Request) {
  const m = await member(req, { scheduler: true });
  if (!m) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  const body: any = await req.json().catch(() => ({}));
  const [{ data: st }, { data: actors }, { data: all }] = await Promise.all([
    m.sb.from('tenant_settings').select('tenant_id,agents_paused,paused_entities').limit(1),
    m.sb.from('actors').select('name,kind,active,role'),
    m.sb.from('routines').select('*').eq('active', true).order('last_run_at', { ascending: true, nullsFirst: true }),
  ]);
  const s = st?.[0];
  if (!s) return Response.json({ ok: false, message: 'Not a member of any board.' }, { status: 403 });
  if (s.agents_paused) return Response.json({ ok: true, raised: 0, message: 'The kill switch is on.' });
  const triager = (actors || []).find((a: any) => a.role === 'triage' && a.active)?.name;
  const due = (all || []).filter((r: any) => (body.id ? r.id === body.id : !r.last_run_at || Date.now() - new Date(r.last_run_at).getTime() >= r.every_hours * 3600000)).slice(0, body.id ? 1 : 3);
  const out: string[] = []; let raised = 0;
  for (const r of due) {
    const agent = (actors || []).find((a: any) => a.name === r.agent && a.kind === 'agent');
    const note = async (t: string, ran = false) => { await m.sb.from('routines').update({ last_result: t, ...(ran ? { last_run_at: new Date().toISOString() } : {}) }).eq('id', r.id); out.push('"' + r.title + '": ' + t); };
    if (!agent?.active) { await note('Not raised: ' + r.agent + ' is switched off.'); continue; }
    if ((s.paused_entities || []).includes(r.entity)) { await note('Not raised: ' + r.entity + ' is paused.'); continue; }
    if (!triager) { await note('Not raised: no triage agent is active.'); continue; }
    if (r.feed === 'zion_next_steps' && !process.env.ZION_CRM_DB_PASSWORD) { await m.sb.rpc('feed_synced', { p_name: 'Zion CRM', p_ok: false }); await note('Not raised: the Zion CRM connection is not set up.'); continue; }
    const period = body.id ? 'now-' + Date.now() : String(Math.floor(Date.now() / (r.every_hours * 3600000)));

    // One routine, many items: a chase is per unpaid invoice, not per run. Raised at tier 3, so every one
    // reaches the owner whatever templates are live. The CRM decides what is unpaid; this only decides how
    // long is long enough to ask.
    if (r.feed === 'usor_waiting') {
      if (!process.env.ZION_CRM_DB_PASSWORD) { await m.sb.rpc('feed_synced', { p_name: 'Zion CRM', p_ok: false }); await note('Not raised: the Zion CRM connection is not set up.'); continue; }
      const got = await crmWaitingOnUsor();
      await m.sb.rpc('feed_synced', { p_name: 'Zion CRM', p_ok: Boolean(got.rows) });
      if (!got.rows) { await note('Not raised: the Zion CRM could not be read (' + (got.why || 'no answer') + ').'); continue; }
      const ready = got.rows.filter((w) => w.days >= CHASE_AFTER_DAYS);
      let made = 0, failed = '';
      for (const w of ready.slice(0, 10)) {
        const { data: id, error } = await m.sb.rpc('agent_ingest', {
          p_actor: 'Chief-of-Staff agent', p_escalate: false,
          p_item: { entity: r.entity, category: 'Payment follow-up', priority: w.days >= 60 ? 'High' : 'Normal', tier: 3, external: true,
            title: ('Unpaid ' + w.days + ' days: authorization ' + w.authorization).slice(0, 200),
            summary: usorChaseContext(w),
            source_note: 'Raised by the routine "' + r.title + '" from the Zion CRM Waiting on USOR list.',
            payload_ref: 'usor:' + w.authorization, idempotency_key: 'usor:' + w.authorization + ':' + period },
        });
        if (error) { failed = error.message; break; }
        if (!id) continue;
        const { error: e2 } = await m.sb.rpc('agent_step', { p_item: id, p_actor: triager, p_from: 'Ingested', p_patch: { status: 'Queued', assigned_executor: r.agent }, p_checks: null });
        if (!e2) { made++; raised++; }
      }
      await note(failed ? 'Stopped after ' + made + ': ' + failed
        : made ? made + ' unpaid invoice' + (made === 1 ? '' : 's') + ' raised for a chase.'
        : ready.length ? 'Already raised for this period.'
        : got.rows.length + ' unpaid, none past ' + CHASE_AFTER_DAYS + ' days.', true);
      continue;
    }

    const when = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', dateStyle: 'medium' }).format(new Date());
    const { data: id, error } = await m.sb.rpc('agent_ingest', {
      p_actor: 'Chief-of-Staff agent', p_escalate: false,
      p_item: { entity: r.entity, category: 'Routine', priority: 'Normal', tier: 3, external: false,
        title: (r.title + ' (' + when + ')').slice(0, 200), summary: r.instruction,
        source_note: 'Raised by the routine "' + r.title + '" for ' + r.agent + '.', payload_ref: 'routine:' + r.id, idempotency_key: 'routine:' + r.id + ':' + period },
    });
    if (error) { await note('Not raised: ' + error.message); continue; }
    if (!id) { await note('Already raised for this period.', true); continue; }
    // Handed straight to its agent: a routine names who does it, so triage has nothing to decide.
    const { error: e2 } = await m.sb.rpc('agent_step', { p_item: id, p_actor: triager, p_from: 'Ingested', p_patch: { status: 'Queued', assigned_executor: r.agent }, p_checks: null });
    await note(e2 ? 'Raised, but not handed over: ' + e2.message : 'Raised and handed to ' + r.agent + '.', true);
    if (!e2) raised++;
  }
  return Response.json({ ok: true, raised, message: due.length ? out.join(' ') : 'Nothing is due.' });
}

// The scheduler calls with GET. It does exactly what the button does.
export async function GET(req: Request) {
  return POST(new Request(req.url, { method: 'POST', headers: { authorization: req.headers.get('authorization') || '', 'content-type': 'application/json' }, body: '{}' }));
}
