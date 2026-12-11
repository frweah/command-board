import { member } from '../../../../lib/member';
import { connect, googleConfigured, readState } from '../../../../lib/google';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const m = await member(req);
  if (!m) return Response.json({ ok: false, message: 'Sign in to the board first, then connect again.' }, { status: 401 });
  if (!googleConfigured()) return Response.json({ ok: false, message: 'The Google settings are not on the server yet.' });
  const { code, state } = await req.json().catch(() => ({}));
  if (!code || !readState(state, m.user.id)) return Response.json({ ok: false, message: 'That sign-in link has expired. Start again from Settings.' }, { status: 400 });
  try {
    const account = await connect(m.sb, String(code), new URL('/api/google/callback', req.url).toString());
    await m.sb.rpc('feed_synced', { p_name: 'Google Calendar', p_ok: true });
    return Response.json({ ok: true, account });
  } catch (e: any) {
    return Response.json({ ok: false, message: String(e?.message || 'The connection failed.').slice(0, 240) });
  }
}
