// Server-only. Read-only Google Calendar for the owner's main calendar. Events are fetched when the board asks
// and are never stored.
import type { SupabaseClient } from '@supabase/supabase-js';
import * as vault from './vault';
import type { Ev } from './day';

const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
const id = () => process.env.GOOGLE_CLIENT_ID || '';
const secret = () => process.env.GOOGLE_CLIENT_SECRET || '';
export const googleConfigured = () => Boolean(id() && secret());
export const makeState = (userId: string) => vault.makeState(secret(), userId);
export const readState = (state: string, userId: string) => vault.readState(secret(), state, userId);

export const authorizeUrl = (redirect: string, state: string) =>
  'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: id(), redirect_uri: redirect, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', state,
  }).toString();

async function tokenCall(params: Record<string, string>) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id(), client_secret: secret(), ...params }).toString(),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new Error(String(j.error_description || j.error || 'Google refused the sign-in.').slice(0, 200));
  return j as { access_token: string; refresh_token?: string; scope?: string };
}

export async function connect(sb: SupabaseClient, code: string, redirect: string) {
  const t = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirect });
  if (!t.refresh_token) throw new Error('Google gave no lasting access. Remove Command Board under your Google account access settings, then connect again.');
  const cal: any = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary', { headers: { authorization: 'Bearer ' + t.access_token } }).then((r) => r.json());
  const account = String(cal.id || '').toLowerCase();
  const { data: tenants } = await sb.from('tenants').select('id').limit(1);
  if (!tenants?.[0]) throw new Error('Not a member of any board.');
  const { error } = await sb.from('connections').upsert({ tenant_id: tenants[0].id, name: 'google', account, secret_enc: vault.seal(secret(), t.refresh_token), scopes: t.scope || SCOPE, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  return account;
}

// Today's events on the main calendar. Throws with a plain reason when the connection no longer works.
export async function googleEvents(sb: SupabaseClient, tenant: string, start: Date, end: Date): Promise<Ev[] | null> {
  if (!googleConfigured()) return null;
  const { data } = await sb.from('connections').select('secret_enc').eq('tenant_id', tenant).eq('name', 'google').maybeSingle();
  if (!data?.secret_enc) return null;
  let t;
  try { t = await tokenCall({ grant_type: 'refresh_token', refresh_token: vault.open(secret(), data.secret_enc) }); }
  catch { throw new Error('The Google connection has expired. Reconnect it in Settings.'); }
  const url = 'https://www.googleapis.com/calendar/v3/calendars/primary/events?' + new URLSearchParams({
    timeMin: start.toISOString(), timeMax: end.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '50',
  }).toString();
  const res = await fetch(url, { headers: { authorization: 'Bearer ' + t.access_token } });
  if (!res.ok) throw new Error('Google Calendar could not be read just now.');
  const items: any[] = (await res.json()).items || [];
  return items.filter((e) => e.status !== 'cancelled').map((e) => ({
    source: 'Google Calendar' as const, title: String(e.summary || '(no title)').slice(0, 200),
    start: e.start?.dateTime || e.start?.date, end: e.end?.dateTime || e.end?.date, allDay: !e.start?.dateTime,
    location: String(e.location || '').slice(0, 200),
  }));
}
