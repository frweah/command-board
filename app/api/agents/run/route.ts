import { createClient } from '@supabase/supabase-js';
import { runAgents } from '../../../../lib/agents';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// Runs one pass of the agent chain as the signed-in member. Row-level security and the database guard apply to every write.
export async function POST(req: Request) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: { headers: { Authorization: 'Bearer ' + token } },
    auth: { persistSession: false },
  });
  const { data: u } = await sb.auth.getUser(token);
  if (!u?.user) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  try {
    return Response.json(await runAgents(sb, 4));
  } catch (e: any) {
    return Response.json({ ok: false, message: String(e?.message || 'The run failed.').slice(0, 200), steps: [], remaining: 0 }, { status: 500 });
  }
}
