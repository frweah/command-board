import { member } from '../../../../lib/member';
import { connect, msConfigured, readState } from '../../../../lib/graph';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const m = await member(req);
  if (!m) return Response.json({ ok: false, message: 'Sign in to the board first, then connect again.' }, { status: 401 });
  if (!msConfigured()) return Response.json({ ok: false, message: 'The Microsoft settings are not on the server yet.' });
  const { code, state } = await req.json().catch(() => ({}));
  const which = readState(state, m.user.id);
  if (!code || !which) return Response.json({ ok: false, message: 'That sign-in link has expired. Start again from Settings.' }, { status: 400 });
  try {
    const account = await connect(m.sb, String(code), new URL('/ms-callback', req.url).toString(), which);
    return Response.json({ ok: true, account });
  } catch (e: any) {
    return Response.json({ ok: false, message: String(e?.message || 'The connection failed.').slice(0, 200) });
  }
}
