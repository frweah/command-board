import { member } from '../../../../lib/member';
import { runAgents } from '../../../../lib/agents';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// Runs one pass of the agent chain as the signed-in member. Row-level security and the database guard apply to every write.
export async function POST(req: Request) {
  const m = await member(req, { scheduler: true });
  if (!m) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  try {
    return Response.json(await runAgents(m.sb, 4));
  } catch (e: any) {
    return Response.json({ ok: false, message: String(e?.message || 'The run failed.').slice(0, 200), steps: [], remaining: 0 }, { status: 500 });
  }
}

// The scheduler calls with GET. It does exactly what the button does.
export async function GET(req: Request) {
  return POST(new Request(req.url, { method: 'POST', headers: { authorization: req.headers.get('authorization') || '', 'content-type': 'application/json' }, body: '{}' }));
}
