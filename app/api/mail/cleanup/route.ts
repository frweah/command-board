import { member } from '../../../../lib/member';
import { graphToken } from '../../../../lib/graph';
import { BOXES, listInbox, moveToDeleted } from '../../../../lib/mail';
import { classify } from '../../../../lib/cleanup';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const OWN_DOMAINS = ['weahagency.com', 'axfpro.com', 'zionvocrehab.com', 'zionpersonalcareagency.com', 'wsautah.com'];

// Two steps, never one. {propose:true} reads the inboxes and raises one item listing the mail it believes is junk,
// for the owner to approve. {item} then moves exactly the messages on that approved list to Deleted Items, where
// Outlook keeps them recoverable. Nothing is ever deleted outright, and nothing moves without an approved item.
export async function POST(req: Request) {
  const m = await member(req, { scheduler: true });
  if (!m) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  const body: any = await req.json().catch(() => ({}));
  const [{ data: st }, { data: conns }] = await Promise.all([
    m.sb.from('tenant_settings').select('tenant_id,mail_reader,agents_paused').limit(1),
    m.sb.from('connections').select('name,account').limit(10),
  ]);
  const s = st?.[0];
  if (!s) return Response.json({ ok: false, message: 'Not a member of any board.' }, { status: 403 });
  const on: string[] = s.mail_reader || [];
  if (!on.length) return Response.json({ ok: true, message: 'The mail reader is switched off, so there is nothing to read.' });
  const mine = (conns || []).map((c: any) => String(c.account || '').toLowerCase()).filter(Boolean);
  const tokens: Record<string, string | null> = {};
  const tokenFor = async (connection: string) => {
    if (!(connection in tokens)) tokens[connection] = await graphToken(m.sb, s.tenant_id, connection);
    return tokens[connection];
  };

  if (body.propose) {
    if (s.agents_paused) return Response.json({ ok: true, message: 'The kill switch is on.' });
    const since = new Date(Date.now() - 30 * 864e5);
    const junk: any[] = []; const ask: any[] = []; let looked = 0; const notes: string[] = [];
    for (const b of BOXES.filter((x) => on.includes(x.group))) {
      const token = await tokenFor(b.connection);
      const address = b.box === 'me' ? ((conns || []).find((c: any) => c.name === b.connection)?.account || b.connection) : b.box;
      const mail = token ? await listInbox(token, b.box, since, 200) : null;
      if (!mail) { notes.push(address + ' could not be read'); continue; }
      looked += mail.length;
      for (const x of mail) {
        const v = classify(x, OWN_DOMAINS, mine);
        const row = { connection: b.connection, box: b.box, address, id: x.id, from: x.fromAddress, subject: x.subject, received: x.received, why: v.why };
        if (v.verdict === 'junk') junk.push(row);
        else if (v.verdict === 'ask') ask.push(row);
      }
    }
    if (!junk.length) {
      return Response.json({ ok: true, raised: 0, looked, message: 'Looked at ' + looked + ' messages and found nothing safe to offer for deletion.' + (ask.length ? ' ' + ask.length + ' are automated but may matter, so they were left alone.' : '') });
    }
    const bySender: Record<string, number> = {};
    for (const r of junk) bySender[r.from] = (bySender[r.from] || 0) + 1;
    const senders = Object.entries(bySender).sort((a, b) => b[1] - a[1]);
    const when = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', dateStyle: 'medium' }).format(new Date());
    const summary = [
      'Read ' + looked + ' messages from the last 30 days across ' + BOXES.filter((x) => on.includes(x.group)).length + ' inboxes.',
      junk.length + ' look like junk and are listed below. Approving this item moves exactly these to Deleted Items, where Outlook keeps them recoverable for about 30 days. Nothing is deleted outright.',
      ask.length ? ask.length + ' more are automated but touch money, access or a deadline, so they were left alone and are not on this list: ' + ask.slice(0, 10).map((r: any) => r.subject).join(' | ') : 'Nothing automated was held back.',
      'BY SENDER\n' + senders.map(([f, n]) => '- ' + f + ': ' + n).join('\n'),
      'EVERY MESSAGE\n' + junk.map((r: any) => '- [' + r.address + '] ' + r.from + ' — ' + r.subject + ' (' + r.why + ')').join('\n'),
      notes.length ? 'Could not read: ' + notes.join(', ') : '',
    ].filter(Boolean).join('\n\n');
    const { data: id, error } = await m.sb.rpc('agent_ingest', {
      p_actor: 'Chief-of-Staff agent', p_escalate: true,
      p_item: { entity: 'Executive', category: 'Mailbox cleanup', priority: 'Low', tier: 3, external: false,
        title: ('Mailbox cleanup: ' + junk.length + ' to delete (' + when + ')').slice(0, 200),
        summary: summary.slice(0, 19000),
        source_note: 'Decided by code from sender and subject patterns, with no AI involved. Approve to move them; nothing moves until you do.',
        idempotency_key: 'cleanup:' + new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver' }).format(new Date()) },
    });
    if (error) return Response.json({ ok: false, message: error.message }, { status: 400 });
    if (!id) return Response.json({ ok: true, raised: 0, message: 'A cleanup list was already raised today.' });
    // The exact message ids live on the item, so approval acts on the list the owner actually read.
    await m.sb.from('work_items').update({ plan: { cleanup: junk } }).eq('item_id', id);
    return Response.json({ ok: true, raised: 1, junk: junk.length, held: ask.length, looked, message: junk.length + ' proposed for deletion. It is in Needs you: nothing moves until you approve it.' });
  }

  // Carrying out an approved list. The item decides what moves, and a person must have approved it.
  const itemId = String(body.item || '');
  if (!itemId) return Response.json({ ok: false, message: 'Say which cleanup item to carry out.' }, { status: 400 });
  const { data: rows } = await m.sb.from('work_items').select('item_id,status,category,plan').eq('item_id', itemId).limit(1);
  const it = rows?.[0];
  if (!it) return Response.json({ ok: false, message: 'That item was not found.' }, { status: 404 });
  if (it.category !== 'Mailbox cleanup') return Response.json({ ok: false, message: 'That item is not a mailbox cleanup.' }, { status: 400 });
  if (it.status !== 'Approved') return Response.json({ ok: false, message: 'Approve the item first. It is ' + it.status + '.' }, { status: 400 });
  const list: any[] = Array.isArray(it.plan?.cleanup) ? it.plan.cleanup : [];
  if (!list.length) return Response.json({ ok: false, message: 'That item carries no list of messages.' }, { status: 400 });
  let moved = 0; const failed: string[] = [];
  for (const r of list) {
    const token = await tokenFor(r.connection);
    if (!token) { failed.push(r.subject); continue; }
    if (await moveToDeleted(token, r.box, r.id)) moved++; else failed.push(r.subject);
  }
  const note = 'Moved ' + moved + ' of ' + list.length + ' to Deleted Items.' + (failed.length ? ' ' + failed.length + ' could not be moved.' : '');
  await m.sb.from('work_items').update({ status: 'Completed', plan: { ...(it.plan || {}), cleanup_done: { at: new Date().toISOString(), moved, failed: failed.length } } }).eq('item_id', itemId);
  return Response.json({ ok: true, moved, failed: failed.length, message: note });
}
