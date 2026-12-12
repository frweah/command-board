// The board's door into the Zion CRM database. It signs in as command_board_agent, an account that can run
// three functions in the command_board schema and read no tables. Only the password is secret; it lives in
// ZION_CRM_DB_PASSWORD on the server and never reaches the browser.
import { Client } from 'pg';

const REF = process.env.ZION_CRM_REF || 'mthhzyzqnttjycacvsqz';
const REGION = process.env.ZION_CRM_REGION || 'us-west-2';
// Supabase's shared pooler answers on one of these names depending on when the project was made.
const HOSTS = process.env.ZION_CRM_DB_HOST ? [process.env.ZION_CRM_DB_HOST] : ['aws-1-' + REGION + '.pooler.supabase.com', 'aws-0-' + REGION + '.pooler.supabase.com'];

export type CrmPayments = { latestPaidOn: string | null; items: Record<string, { lines: number; paidLines: number; lastPaidOn: string | null; lastSubmittedOn: string | null }> };

async function run<T>(sql: string, args: any[]): Promise<{ ok: boolean; value?: T; why?: string }> {
  const password = process.env.ZION_CRM_DB_PASSWORD;
  if (!password) return { ok: false, why: 'no password saved' };
  let why = 'could not connect';
  for (const host of HOSTS) {
    // The connection is encrypted. The pooler's certificate comes from Supabase's own authority, which Node does not carry, so it is not verified.
    const c = new Client({ host, port: 6543, database: 'postgres', user: 'command_board_agent.' + REF, password, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 6000, statement_timeout: 10000 });
    try {
      await c.connect();
      const r = await c.query(sql, args);
      return { ok: true, value: r.rows[0]?.v as T };
    } catch (e: any) {
      const m = String(e?.message || e);
      why = /password|authentication/i.test(m) ? 'the password was not accepted' : /tenant or user not found/i.test(m) ? 'account not found on this host' : /permission denied/i.test(m) ? 'permission denied' : 'could not connect';
      if (why === 'the password was not accepted' || why === 'permission denied') return { ok: false, why };
    } finally { c.end().catch(() => {}); }
  }
  return { ok: false, why };
}

// Payment status for the authorization numbers given: counts and dates only, never a client name.
export async function crmPayments(numbers: string[]): Promise<{ data: CrmPayments | null; why?: string }> {
  const r = await run<any>('select command_board.payment_status($1::text[]) as v', [numbers.slice(0, 20)]);
  if (!r.ok) return { data: null, why: r.why };
  const items: CrmPayments['items'] = {};
  for (const i of r.value?.items || []) items[String(i.number).toUpperCase()] = { lines: Number(i.lines), paidLines: Number(i.paid_lines), lastPaidOn: i.last_paid_on, lastSubmittedOn: i.last_submitted_on };
  return { data: { latestPaidOn: r.value?.latest_paid_on || null, items } };
}

// Adds one line to the client's contact log after an approved payment follow-up has been sent. Same key twice records once.
export async function crmRecordFollowup(authorization: string, to: string, sentAt: string, key: string): Promise<string> {
  const r = await run<string>('select command_board.record_followup($1, $2, $3::timestamptz, $4) as v', [authorization, to, sentAt, key]);
  return r.ok ? String(r.value) : 'not recorded: ' + r.why;
}

// How many items the CRM's what-is-next list holds. A count only: used to prove the door opens.
export async function crmNextCount(): Promise<{ count: number | null; why?: string }> {
  const r = await run<number>('select count(*)::int as v from command_board.zion_next_steps()', []);
  return r.ok ? { count: r.value ?? null } : { count: null, why: r.why };
}

export type CrmStep = { client: string | null; when: string | null; kind: string; href: string; severity: number; what: string };

// The CRM's own what-is-next list for the owner. Read live for the agent and never stored. The CRM decides what
// is due; nothing here re-derives it. No client name is in a row: a client is the link to their page.
export async function crmNextSteps(): Promise<{ rows: CrmStep[] | null; why?: string }> {
  const r = await run<any[]>(
    `select coalesce(json_agg(json_build_object('client', client_id, 'when', "when", 'kind', kind, 'href', action_href, 'severity', severity, 'what', what)), '[]'::json) as v from command_board.zion_next_steps()`, []);
  return r.ok ? { rows: (r.value || []) as CrmStep[] } : { rows: null, why: r.why };
}
