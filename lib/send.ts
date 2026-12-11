// Sending. The only file that sends mail. Which mailbox may speak for which entity is fixed here in code:
// Zion mail goes only through the Zion connection, and nothing else may use it.
import { MS_ACCOUNTS } from './graph';

// first = the address used unless another is chosen; 'me' stands for the connected account itself.
export const SENDERS: Record<string, { connection: string; from: string[] }> = {
  'Zion Voc Rehab': { connection: 'microsoft-zion', from: ['me', 'office@zionvocrehab.com', 'billing@zionvocrehab.com'] },
  'Personal Care': { connection: 'microsoft', from: ['info@zionpersonalcareagency.com'] },
  Insurance: { connection: 'microsoft', from: ['contact@axfpro.com'] },
  Mortgage: { connection: 'microsoft', from: ['contact@axfpro.com'] },
  Tax: { connection: 'microsoft', from: ['contact@axfpro.com'] },
  Executive: { connection: 'microsoft', from: ['me'] },
};
export const addresses = (entity: string, account: string) => (SENDERS[entity]?.from || []).map((f) => (f === 'me' ? account : f));
// Every address the board may send from, with the connection that carries it.
export function allSenders(conns: { name: string; account: string }[]) {
  const out: { address: string; connection: string; account: string; entities: string[] }[] = [];
  for (const [entity, s] of Object.entries(SENDERS)) {
    const c = conns.find((x) => x.name === s.connection);
    if (!c) continue;
    for (const address of addresses(entity, c.account)) {
      const hit = out.find((o) => o.address === address);
      if (hit) hit.entities.push(entity); else out.push({ address, connection: c.name, account: c.account, entities: [entity] });
    }
  }
  return out;
}

// Rules code can decide for itself on the final text. Any one failing stops the send, whoever approved it.
export const SEND_STOPS = ['no_verify_marker', 'no_card_numbers', 'no_ssn_return_data', 'no_rate_terms', 'no_health_detail', 'nmls_disclosure', 'warrants_check'];

// The address a message may leave from, or a reason it may not.
export function senderFor(entity: string, account: string | undefined, want: string): { connection: string; from: string } | { error: string } {
  const s = SENDERS[entity];
  if (!s) return { error: 'No sending mailbox is set for ' + entity + ' yet.' };
  if (!account) return { error: 'The ' + MS_ACCOUNTS[s.connection].label + ' mailbox is not connected.' };
  if (!MS_ACCOUNTS[s.connection].allow(account)) return { error: 'The connected account does not belong to this entity.' };
  const allowed = addresses(entity, account);
  const from = (want || allowed[0]).toLowerCase();
  if (!allowed.includes(from)) return { error: from + ' is not a mailbox ' + entity + ' sends from.' };
  if ((entity === 'Zion Voc Rehab') !== from.endsWith('@zionvocrehab.com')) return { error: 'Zion mail goes only from a zionvocrehab.com mailbox, and only Zion mail does.' };
  return { connection: s.connection, from };
}

// A draft may open with its own "Subject:" line. The body is what follows.
export function splitDraft(draft: string): { subject: string; body: string } {
  const m = draft.match(/^\s*subject:\s*(.+)\r?\n+/i);
  return m ? { subject: m[1].trim().slice(0, 300), body: draft.slice(m[0].length).trim() } : { subject: '', body: draft.trim() };
}

const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean).map((address) => ({ emailAddress: { address } }));

export async function sendMail(token: string, account: string, from: string, to: string, cc: string, subject: string, body: string): Promise<{ ok: boolean; detail: string }> {
  const base = 'https://graph.microsoft.com/v1.0/' + (from === account ? 'me' : 'users/' + encodeURIComponent(from));
  try {
    const res = await fetch(base + '/sendMail', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ message: { subject, body: { contentType: 'Text', content: body }, toRecipients: list(to), ccRecipients: list(cc) }, saveToSentItems: true }),
    });
    if (res.status === 202) return { ok: true, detail: 'Accepted by Microsoft for delivery.' };
    const j: any = await res.json().catch(() => ({}));
    const denied = res.status === 403 || /SendAs|send as|AccessDenied/i.test(String(j?.error?.code) + String(j?.error?.message));
    return { ok: false, detail: denied ? 'Microsoft refused: the connected account is not allowed to send as ' + from + '.' : 'Microsoft refused the message (' + res.status + ').' };
  } catch { return { ok: false, detail: 'Microsoft could not be reached. Check the Sent folder before trying again.' }; }
}
