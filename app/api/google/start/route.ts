import { member } from '../../../../lib/member';
import { authorizeUrl, googleConfigured, makeState } from '../../../../lib/google';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const m = await member(req);
  if (!m) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  if (!googleConfigured()) return Response.json({ ok: false, message: 'The Google settings are not on the server yet.' });
  return Response.json({ ok: true, url: authorizeUrl(new URL('/api/google/callback', req.url).toString(), makeState(m.user.id)) });
}
