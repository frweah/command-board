import { member, unattendedReady } from '../../../lib/member';

export const dynamic = 'force-dynamic';

// Tells a signed-in member whether unattended runs are set up, and whether the runner account can reach the board.
export async function GET(req: Request) {
  const m = await member(req);
  if (!m) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  const have = { secret: String(process.env.CRON_SECRET || '').length >= 16, email: Boolean(process.env.BOARD_RUNNER_EMAIL), password: Boolean(process.env.BOARD_RUNNER_PASSWORD) };
  if (!unattendedReady()) return Response.json({ ok: true, ready: false, have, message: 'Not set up yet.' });
  const runner = await member(new Request(req.url, { headers: { authorization: 'Bearer ' + process.env.CRON_SECRET } }), { scheduler: true });
  if (!runner) return Response.json({ ok: true, ready: false, have, message: 'The runner account could not sign in. Check its email and password.' });
  const { data } = await runner.sb.from('members').select('role').eq('email', String(process.env.BOARD_RUNNER_EMAIL).toLowerCase()).limit(1);
  const role = data?.[0]?.role;
  if (role !== 'delegate') return Response.json({ ok: true, ready: false, have, message: role ? 'The runner account is on the board as ' + role + '; it needs to be a delegate.' : 'The runner account signs in but has not been added to the board.' });
  return Response.json({ ok: true, ready: true, have, message: 'On. The board works on its own every five minutes.' });
}
