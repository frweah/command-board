// Server-only. The board's Microsoft connection: one delegated sign-in by the owner, kept as an encrypted
// refresh token. Read-only scopes. Nothing here sends mail.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export const MS_SCOPES = 'offline_access User.Read Mail.Read Mail.Read.Shared Calendars.Read Files.Read';
const tenantId = () => process.env.MS_TENANT_ID || '';
const clientId = () => process.env.MS_CLIENT_ID || '';
const secret = () => process.env.MS_CLIENT_SECRET || '';
export const msConfigured = () => Boolean(tenantId() && clientId() && secret());

// The stored token is encrypted with a key derived from the client secret, which only the server holds.
const key = () => Buffer.from(hkdfSync('sha256', secret(), 'command-board-token-v1', 'refresh-token', 32));
export function seal(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString('base64url')).join('.');
}
export function open(sealed: string) {
  const [iv, tag, body] = sealed.split('.').map((s) => Buffer.from(s, 'base64url'));
  const d = createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString('utf8');
}

// The state value ties the Microsoft round trip to the signed-in member who started it. Ten minutes.
const sign = (s: string) => createHmac('sha256', secret()).update(s).digest('base64url');
export function makeState(userId: string) {
  const body = Buffer.from(JSON.stringify({ u: userId, e: Date.now() + 600000, n: randomBytes(8).toString('hex') })).toString('base64url');
  return body + '.' + sign(body);
}
export function readState(state: string, userId: string) {
  const [body, mac] = String(state || '').split('.');
  if (!body || !mac) return false;
  const a = Buffer.from(mac), b = Buffer.from(sign(body));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try { const j = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); return j.u === userId && j.e > Date.now(); } catch { return false; }
}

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
