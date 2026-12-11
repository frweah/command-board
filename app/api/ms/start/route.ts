import { member } from '../../../../lib/member';
import { authorizeUrl, makeState, msConfigured, MS_ACCOUNTS } from '../../../../lib/graph';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const m = await member(req);
  if (!m) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  if (!msConfigured()) return Response.json({ ok: false, message: 'The Microsoft settings are not on the server yet.' });
  const { which } = await req.json().catch(() => ({}));
  const w = MS_ACCOUNTS[which] ? which : 'microsoft';
  const redirect = new URL('/ms-callback', req.url).toString();
  return Response.json({ ok: true, url: authorizeUrl(redirect, makeState(m.user.id, w)) });
}
