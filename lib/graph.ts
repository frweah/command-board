// Server-only. The board's Microsoft connection: one delegated sign-in by the owner, kept as an encrypted
// refresh token. Read-only scopes. Nothing here sends mail.
import * as vault from './vault';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Ev } from './day';

export const MS_SCOPES = 'offline_access User.Read Mail.Read Mail.Read.Shared Calendars.Read Files.Read';
const tenantId = () => process.env.MS_TENANT_ID || '';
const clientId = () => process.env.MS_CLIENT_ID || '';
const secret = () => process.env.MS_CLIENT_SECRET || '';
export const msConfigured = () => Boolean(tenantId() && clientId() && secret());

export const seal = (plain: string) => vault.seal(secret(), plain);
export const open = (sealed: string) => vault.open(secret(), sealed);
export const makeState = (userId: string) => vault.makeState(secret(), userId);
export const readState = (state: string, userId: string) => vault.readState(secret(), state, userId);

export const authorizeUrl = (redirect: string, state: string) =>
  'https://login.microsoftonline.com/' + tenantId() + '/oauth2/v2.0/authorize?' + new URLSearchParams({
    client_id: clientId(), response_type: 'code', redirect_uri: redirect, response_mode: 'query', scope: MS_SCOPES, state, prompt: 'select_account',
  }).toString();

async function tokenCall(params: Record<string, string>) {
  const res = await fetch('https://login.microsoftonline.com/' + tenantId() + '/oauth2/v2.0/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId(), client_secret: secret(), scope: MS_SCOPES, ...params }).toString(),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || !j.refresh_token) throw new Error(String(j.error_description || j.error || 'Microsoft refused the sign-in.').split('\n')[0].slice(0, 200));
  return j as { access_token: string; refresh_token: string; scope: string };
}

// Finishes the sign-in and stores the connection for the member's board.
export async function connect(sb: SupabaseClient, code: string, redirect: string) {
  const t = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirect });
  const me: any = await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName', { headers: { authorization: 'Bearer ' + t.access_token } }).then((r) => r.json());
  const account = String(me.mail || me.userPrincipalName || '').toLowerCase();
  const { data: tenants } = await sb.from('tenants').select('id').limit(1);
  if (!tenants?.[0]) throw new Error('Not a member of any board.');
  const { error } = await sb.from('connections').upsert({ tenant_id: tenants[0].id, name: 'microsoft', account, secret_enc: seal(t.refresh_token), scopes: t.scope, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  return account;
}

// A fresh access token, or null when there is no working connection. Stores the rotated refresh token.
export async function graphToken(sb: SupabaseClient, tenant: string): Promise<string | null> {
  if (!msConfigured()) return null;
  const { data } = await sb.from('connections').select('secret_enc').eq('tenant_id', tenant).eq('name', 'microsoft').maybeSingle();
  if (!data?.secret_enc) return null;
  try {
    const t = await tokenCall({ grant_type: 'refresh_token', refresh_token: open(data.secret_enc) });
    await sb.from('connections').update({ secret_enc: seal(t.refresh_token), updated_at: new Date().toISOString() }).eq('tenant_id', tenant).eq('name', 'microsoft');
    return t.access_token;
  } catch { return null; }
}

// Today's events on the connected Microsoft account's calendar. Null when not connected.
export async function outlookEvents(sb: SupabaseClient, tenant: string, start: Date, end: Date): Promise<Ev[] | null> {
  const token = await graphToken(sb, tenant);
  if (!token) return null;
  const url = 'https://graph.microsoft.com/v1.0/me/calendarView?' + new URLSearchParams({
    startDateTime: start.toISOString(), endDateTime: end.toISOString(), $select: 'subject,start,end,isAllDay,location,isCancelled,showAs', $orderby: 'start/dateTime', $top: '50',
  }).toString();
  const res = await fetch(url, { headers: { authorization: 'Bearer ' + token, Prefer: 'outlook.timezone="UTC"' } });
  if (!res.ok) throw new Error('Outlook calendar could not be read just now.');
  const items: any[] = (await res.json()).value || [];
  const z = (s: string) => (s && !/[zZ]|[+-]\d\d:\d\d$/.test(s) ? s + 'Z' : s);
  return items.filter((e) => !e.isCancelled && e.showAs !== 'free').map((e) => ({
    source: 'Outlook calendar' as const, title: String(e.subject || '(no title)').slice(0, 200),
    start: z(e.start?.dateTime), end: z(e.end?.dateTime), allDay: Boolean(e.isAllDay), location: String(e.location?.displayName || '').slice(0, 200),
  }));
}
