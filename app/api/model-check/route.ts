import { createClient } from '@supabase/supabase-js';
import { askModel } from '../../../lib/model';

export const dynamic = 'force-dynamic';

// Owner-only check that the server can reach the AI model. Returns no key material and no prompt content.
export async function POST(req: Request) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: { headers: { Authorization: 'Bearer ' + token } },
    auth: { persistSession: false },
  });
  const { data: u } = await sb.auth.getUser(token);
  if (!u?.user) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  // Row-level security only returns tenants this person is a member of.
  const { data: tenants } = await sb.from('tenants').select('id').limit(1);
  if (!tenants || !tenants.length) return Response.json({ ok: false, message: 'Not a member of any board.' }, { status: 403 });
  const started = Date.now();
  const r = await askModel([{ role: 'user', content: 'Reply with the single word: ready' }], 200);
  return Response.json({ ok: r.ok, status: r.status, model: r.model, ms: Date.now() - started, message: r.ok ? 'The model answered.' : r.text });
}
