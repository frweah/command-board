import { member } from '../../../lib/member';
import { graphToken } from '../../../lib/graph';

export const dynamic = 'force-dynamic';

// Which mailboxes each connection can open. Reads folder counts only: no message is opened.
const BOXES: Record<string, string[]> = {
  microsoft: ['me', 'contact@axfpro.com', 'info@zionpersonalcareagency.com'],
  'microsoft-zion': ['me', 'office@zionvocrehab.com', 'billing@zionvocrehab.com'],
};

export async function POST(req: Request) {
  const m = await member(req);
  if (!m) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  const { data: tenants } = await m.sb.from('tenants').select('id').limit(1);
  if (!tenants?.[0]) return Response.json({ ok: false, message: 'Not a member of any board.' }, { status: 403 });
  const { data: conns } = await m.sb.from('connections').select('name,account').in('name', Object.keys(BOXES));
  const out: any[] = [];
  for (const c of conns || []) {
    const token = await graphToken(m.sb, tenants[0].id, c.name);
    for (const box of BOXES[c.name]) {
      const address = box === 'me' ? c.account : box;
      if (!token) { out.push({ connection: c.name, address, ok: false, note: 'The connection has expired. Reconnect it.' }); continue; }
      const base = 'https://graph.microsoft.com/v1.0/' + (box === 'me' ? 'me' : 'users/' + encodeURIComponent(box));
      const h = { authorization: 'Bearer ' + token };
      const read = await fetch(base + '/mailFolders/inbox?$select=totalItemCount,unreadItemCount', { headers: h });
      const j: any = read.ok ? await read.json() : null;
      out.push({ connection: c.name, address, ok: read.ok, unread: j?.unreadItemCount, total: j?.totalItemCount, note: read.ok ? '' : read.status === 403 || read.status === 404 ? 'This account cannot open that mailbox.' : 'Could not be read just now.' });
    }
  }
  return Response.json({ ok: true, boxes: out });
}
