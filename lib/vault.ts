// Server-only. Encrypts a stored refresh token and signs the sign-in state value, with a key derived from a
// secret that exists only in the server environment.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'crypto';

const key = (secret: string) => Buffer.from(hkdfSync('sha256', secret, 'command-board-token-v1', 'refresh-token', 32));
export function seal(secret: string, plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(secret), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString('base64url')).join('.');
}
export function open(secret: string, sealed: string) {
  const [iv, tag, body] = sealed.split('.').map((s) => Buffer.from(s, 'base64url'));
  const d = createDecipheriv('aes-256-gcm', key(secret), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString('utf8');
}
// The state value ties the round trip to the signed-in member who started it. Ten minutes.
const sign = (secret: string, s: string) => createHmac('sha256', secret).update(s).digest('base64url');
export function makeState(secret: string, userId: string) {
  const body = Buffer.from(JSON.stringify({ u: userId, e: Date.now() + 600000, n: randomBytes(8).toString('hex') })).toString('base64url');
  return body + '.' + sign(secret, body);
}
export function readState(secret: string, state: string, userId: string) {
  const [body, mac] = String(state || '').split('.');
  if (!body || !mac) return false;
  const a = Buffer.from(mac), b = Buffer.from(sign(secret, body));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try { const j = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); return j.u === userId && j.e > Date.now(); } catch { return false; }
}
