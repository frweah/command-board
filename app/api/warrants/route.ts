import { member } from '../../../lib/member';
import { graphToken } from '../../../lib/graph';
import { checkWarrants, fetchWarrants, authNumbers } from '../../../lib/warrants';
import { crmPayments, crmNextCount } from '../../../lib/crm';

export const dynamic = 'force-dynamic';

// Runs the warrants rule on demand for the authorization numbers given. Returns numbers and dates only, never a client name.
export async function POST(req: Request) {
  const m = await member(req);
  if (!m) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  const { data: tenants } = await m.sb.from('tenants').select('id').limit(1);
  if (!tenants?.[0]) return Response.json({ ok: false, message: 'Not a member of any board.' }, { status: 403 });
  const { text } = await req.json().catch(() => ({}));
  const token = await graphToken(m.sb, tenants[0].id);
  if (!token) return Response.json({ ok: false, message: 'Microsoft is not connected, or the connection has expired. Reconnect it below.' });
  const data = await fetchWarrants(token);
  if (!data) return Response.json({ ok: false, message: 'The warrant index could not be read. Check that Warrant Index.xlsx is still in the _Warrants folder with a "Line items" sheet.' });
  const t = String(text || '').slice(0, 2000);
  const [crm, next] = await Promise.all([crmPayments(authNumbers(t)), crmNextCount()]);
  const r = checkWarrants(t, data, crm.data);
  return Response.json({ ok: true, passed: r.passed, detail: r.detail, crm: crm.data ? { latestPaidOn: crm.data.latestPaidOn, nextSteps: next.count } : { error: crm.why }, rows: data.rows.length, indexModified: data.indexModified, newestFile: data.newestFile });
}
