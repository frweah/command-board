import { member } from '../../../../lib/member';
import { graphToken } from '../../../../lib/graph';
import { BOXES, listNew, mailRef } from '../../../../lib/mail';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Turns new mail into board items. An item holds the sender, the subject line and a pointer to the message:
// the body stays in the mailbox. Each message becomes one item, once. At most 10 new items per run.
export async function POST(req: Request) {
  const m = await member(req, { scheduler: true });
  if (!m) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  const [{ data: settings }, { data: conns }] = await Promise.all([m.sb.from('tenant_settings').select('tenant_id,mail_reader,agents_paused').limit(1), m.sb.from('connections').select('name,account')]);
  const s = settings?.[0];
  if (!s) return Response.json({ ok: false, message: 'Not a member of any board.' }, { status: 403 });
  const on: string[] = s.mail_reader || [];
  if (!on.length) return Response.json({ ok: true, added: 0, message: 'The mail reader is switched off.' });
  if (s.agents_paused) return Response.json({ ok: true, added: 0, message: 'The kill switch is on.' });
  const since = new Date(Date.now() - 2 * 86400000);
  const tokens: Record<string, string | null> = {};
  let added = 0; const notes: string[] = [];
  // Whether the mailboxes could be read at all, so the Settings panel stops guessing.
  let tried = false, readAny = false;
  for (const b of BOXES.filter((x) => on.includes(x.group))) {
    const c = (conns || []).find((x: any) => x.name === b.connection);
    if (!c) continue;
    tried = true;
    const address = b.box === 'me' ? c.account : b.box;
    if (!(b.connection in tokens)) tokens[b.connection] = await graphToken(m.sb, s.tenant_id, b.connection);
    const token = tokens[b.connection];
    const mail = token ? await listNew(token, b.box, since) : null;
    if (!mail) { notes.push(address + ' could not be read'); continue; }
    readAny = true;
    for (const x of mail) {
      if (added >= 10) break;
      const when = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(x.received));
      const { data, error } = await m.sb.rpc('agent_ingest', {
        p_actor: 'Chief-of-Staff agent', p_escalate: false,
        p_item: {
          entity: b.entity, category: 'Email', tier: 3, external: false,
          title: ('Email from ' + (x.fromName || x.fromAddress) + ': ' + x.subject).slice(0, 200),
          source_note: 'Email received in ' + address + ' from ' + (x.fromName ? x.fromName + ' ' : '') + '<' + x.fromAddress + '> on ' + when + '.',
          payload_ref: mailRef(b.connection, b.box, x.id), idempotency_key: x.key,
        },
      });
      if (error) { notes.push(error.message); break; }
      if (data) added++;
    }
  }
  if (tried) await m.sb.rpc('feed_synced', { p_name: 'Outlook mail', p_ok: readAny });
  return Response.json({ ok: true, added, message: (added ? added + ' new email' + (added === 1 ? '' : 's') + ' added to the board.' : 'No new mail to add.') + (notes.length ? ' ' + notes.join('; ') + '.' : '') });
}

// The scheduler calls with GET. It does exactly what the button does.
export async function GET(req: Request) {
  return POST(new Request(req.url, { method: 'POST', headers: { authorization: req.headers.get('authorization') || '', 'content-type': 'application/json' }, body: '{}' }));
}
