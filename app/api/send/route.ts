import { member } from '../../../lib/member';
import { graphToken } from '../../../lib/graph';
import { runRules, type Rule } from '../../../lib/rules';
import { fetchWarrants, authNumbers } from '../../../lib/warrants';
import { crmPayments, crmRecordFollowup } from '../../../lib/crm';
import { SEND_STOPS, senderFor, splitDraft, sendMail, SENDERS, allSenders } from '../../../lib/send';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Sends one approved item, or a test to the owner. The database decides whether a send may start
// (switch on, approved, owner or delegate, tested mailbox, never twice); this route re-runs the rules on the
// final words, sends, records a Zion payment follow-up in the CRM, and writes down what happened.
export async function POST(req: Request) {
  const m = await member(req);
  if (!m) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  const b: any = await req.json().catch(() => ({}));
  const { data: conns } = await m.sb.from('connections').select('tenant_id,name,account');

  // A test proves one sending address works. It goes only to the signed-in owner.
  if (b.test) {
    const sdr = allSenders((conns || []) as any).find((x) => x.address === String(b.test).toLowerCase());
    const c = sdr && (conns || []).find((x: any) => x.name === sdr.connection);
    if (!sdr || !c) return Response.json({ ok: false, message: 'That is not an address the board sends from, or its mailbox is not connected.' });
    const to = String(m.user.email || '').toLowerCase();
    const begun = await m.sb.rpc('dispatch_begin', { p_item: null, p_connection: c.name, p_from: sdr.address, p_to: to, p_cc: '', p_subject: 'Command Board test message' });
    if (begun.error) return Response.json({ ok: false, message: begun.error.message });
    const token = await graphToken(m.sb, c.tenant_id, c.name);
    const r = token
      ? await sendMail(token, c.account, sdr.address, to, '', 'Command Board test message', 'This is a test from your Command Board. It was sent from ' + sdr.address + ' to prove that sending from that address works. No reply is needed.')
      : { ok: false, detail: 'The connection has expired. Reconnect it in Settings.' };
    await m.sb.rpc('dispatch_end', { p_id: begun.data, p_ok: r.ok, p_detail: r.detail, p_crm: null });
    return Response.json({ ok: r.ok, message: r.ok ? 'Test sent from ' + sdr.address + ' to ' + to + '.' : r.detail });
  }

  const { data: it } = await m.sb.from('work_items').select('*').eq('item_id', String(b.item_id || '')).maybeSingle();
  if (!it) return Response.json({ ok: false, message: 'Item not found.' });
  const conn = (conns || []).find((x: any) => x.name === SENDERS[it.entity]?.connection);
  const s = senderFor(it.entity, conn?.account, String(b.from || ''));
  if ('error' in s) return Response.json({ ok: false, message: s.error });
  const to = String(b.to || '').trim(), cc = String(b.cc || '').trim();
  const parts = splitDraft(String(it.draft_output || ''));
  const subject = String(b.subject || parts.subject).trim().slice(0, 300);
  if (!to) return Response.json({ ok: false, message: 'Type who this goes to. The board never picks a recipient.' });
  if (!subject) return Response.json({ ok: false, message: 'A subject is needed.' });

  // The rules run again on exactly what will leave, with the payment record read fresh.
  const { data: rules } = await m.sb.from('rule_checks').select('entity,rule_key,description,severity').eq('active', true);
  const final = subject + '\n' + parts.body;
  const itemText = [it.title, it.summary, it.source_note].filter(Boolean).join('\n');
  const hasWarrants = (rules || []).some((r: any) => r.rule_key === 'warrants_check' && r.entity === it.entity);
  const msToken = hasWarrants ? await graphToken(m.sb, it.tenant_id) : null;
  const warrants = msToken ? await fetchWarrants(msToken) : null;
  const crm = hasWarrants ? (await crmPayments(authNumbers(final + '\n' + itemText))).data : undefined;
  const results = runRules((rules || []) as Rule[], { entity: it.entity, category: it.category, external: true, channel: 'email', draft: final, warrants, crm, itemText });
  const stops = results.filter((r) => !r.passed && SEND_STOPS.includes(r.rule_key));
  if (stops.length) return Response.json({ ok: false, message: 'Not sent. ' + stops.map((r) => r.description + (r.detail ? ' (' + r.detail + ')' : '')).join(' '), stops: stops.map((r) => r.rule_key) });

  const begun = await m.sb.rpc('dispatch_begin', { p_item: it.item_id, p_connection: s.connection, p_from: s.from, p_to: to, p_cc: cc, p_subject: subject });
  if (begun.error) return Response.json({ ok: false, message: begun.error.message });
  const token = await graphToken(m.sb, it.tenant_id, s.connection);
  const r = token ? await sendMail(token, conn!.account, s.from, to, cc, subject, parts.body) : { ok: false, detail: 'The connection has expired. Reconnect it in Settings.' };

  // A Zion payment follow-up is written into the client's contact log in the CRM, one line per authorization.
  let crmNote = '';
  if (r.ok && it.entity === 'Zion Voc Rehab' && results.some((x) => x.rule_key === 'warrants_check')) {
    const notes: string[] = [];
    for (const a of authNumbers(final)) notes.push(a + ' ' + (await crmRecordFollowup(a, to, new Date().toISOString(), it.item_id + ':' + a)));
    crmNote = notes.join('; ');
  }
  const ended = await m.sb.rpc('dispatch_end', { p_id: begun.data, p_ok: r.ok, p_detail: r.detail, p_crm: crmNote || null });
  return Response.json({ ok: r.ok, message: r.ok ? 'Sent from ' + s.from + ' to ' + to + '.' + (crmNote ? ' CRM: ' + crmNote + '.' : '') + (ended.error ? ' The board could not record it: ' + ended.error.message : '') : r.detail });
}
