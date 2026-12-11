import { member } from '../../../lib/member';
import { askModel } from '../../../lib/model';

export const dynamic = 'force-dynamic';

// Member-only check that the server can reach the AI model. Returns no key material and no prompt content.
export async function POST(req: Request) {
  const m = await member(req);
  if (!m) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  // Row-level security only returns tenants this person is a member of.
  const { data: tenants } = await m.sb.from('tenants').select('id').limit(1);
  if (!tenants || !tenants.length) return Response.json({ ok: false, message: 'Not a member of any board.' }, { status: 403 });
  const started = Date.now();
  const r = await askModel([{ role: 'user', content: 'Reply with the single word: ready' }], 200);
  return Response.json({ ok: r.ok, status: r.status, model: r.model, ms: Date.now() - started, message: r.ok ? 'The model answered.' : r.text });
}
