// Reading mail. Lists new messages in the connected inboxes and reads one message when an agent needs it.
// Nothing here changes a mailbox: no message is marked read, moved or deleted. Bodies are read live and never stored.
export type Box = { group: 'agency' | 'zion'; connection: string; box: string; entity: string };

// 'me' is the connected account's own inbox. The entity is a starting point; triage files the item properly.
export const BOXES: Box[] = [
  { group: 'agency', connection: 'microsoft', box: 'me', entity: 'Executive' },
  { group: 'agency', connection: 'microsoft', box: 'contact@axfpro.com', entity: 'Other' },
  { group: 'zion', connection: 'microsoft-zion', box: 'me', entity: 'Zion Voc Rehab' },
  { group: 'zion', connection: 'microsoft-zion', box: 'office@zionvocrehab.com', entity: 'Zion Voc Rehab' },
  { group: 'zion', connection: 'microsoft-zion', box: 'billing@zionvocrehab.com', entity: 'Zion Voc Rehab' },
];
export const groupOf = (connection: string) => (connection === 'microsoft-zion' ? 'zion' : 'agency');

const base = (box: string) => 'https://graph.microsoft.com/v1.0/' + (box === 'me' ? 'me' : 'users/' + encodeURIComponent(box));
// A whole word at the start of the address, so a surname like Newsome or Alerton is not caught.
const AUTOMATED = /^(no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|notifications?|alerts?|newsletters?|news|marketing|bounces?)([^a-z@][^@]*)?@/i;

export type NewMail = { id: string; key: string; subject: string; fromName: string; fromAddress: string; received: string };

// Unread messages in the Focused inbox since the given time, newest first. Automated senders are left out.
export async function listNew(token: string, box: string, since: Date, top = 15): Promise<NewMail[] | null> {
  const url = base(box) + '/mailFolders/inbox/messages?' + new URLSearchParams({
    $filter: 'receivedDateTime ge ' + since.toISOString() + ' and isRead eq false', $orderby: 'receivedDateTime desc', $top: String(top),
    $select: 'id,subject,from,receivedDateTime,internetMessageId,inferenceClassification',
  }).toString();
  const res = await fetch(url, { headers: { authorization: 'Bearer ' + token } });
  if (!res.ok) return null;
  const items: any[] = (await res.json()).value || [];
  return items.filter((m) => m.inferenceClassification !== 'other' && m.from?.emailAddress?.address && !AUTOMATED.test(m.from.emailAddress.address)).map((m) => ({
    id: m.id, key: 'mail:' + (m.internetMessageId || m.id), subject: String(m.subject || '(no subject)').slice(0, 200),
    fromName: String(m.from.emailAddress.name || '').slice(0, 80), fromAddress: String(m.from.emailAddress.address).toLowerCase(), received: m.receivedDateTime,
  }));
}

export const mailRef = (connection: string, box: string, id: string) => ['mail', connection, box, id].join('|');
export function parseRef(ref: string | null): { connection: string; box: string; id: string } | null {
  const p = String(ref || '').split('|');
  return p.length === 4 && p[0] === 'mail' ? { connection: p[1], box: p[2], id: p[3] } : null;
}

// One message as plain text, for an agent to read while it works. Cut at 6,000 characters.
export async function readMessage(token: string, box: string, id: string): Promise<string | null> {
  const res = await fetch(base(box) + '/messages/' + encodeURIComponent(id) + '?$select=subject,from,toRecipients,ccRecipients,receivedDateTime,body', {
    headers: { authorization: 'Bearer ' + token, Prefer: 'outlook.body-content-type="text"' },
  });
  if (!res.ok) return null;
  const m: any = await res.json();
  const who = (r: any) => (r?.emailAddress?.name ? r.emailAddress.name + ' ' : '') + '<' + (r?.emailAddress?.address || '') + '>';
  return ['From: ' + who(m.from), 'To: ' + (m.toRecipients || []).map(who).join(', '), (m.ccRecipients || []).length ? 'Cc: ' + m.ccRecipients.map(who).join(', ') : '',
    'Received: ' + m.receivedDateTime, 'Subject: ' + (m.subject || ''), '', String(m.body?.content || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 6000)].filter((x) => x !== '').join('\n');
}

export type InboxMail = { id: string; subject: string; fromName: string; fromAddress: string; received: string; read: boolean; attach: boolean };

// Everything in the inbox since a date, automated senders included. For the cleanup proposal, which has to see
// the junk in order to offer it. Nothing here changes a mailbox.
export async function listInbox(token: string, box: string, since: Date, top = 100): Promise<InboxMail[] | null> {
  const out: InboxMail[] = [];
  let url: string | null = base(box) + '/mailFolders/inbox/messages?' + new URLSearchParams({
    $filter: 'receivedDateTime ge ' + since.toISOString(), $orderby: 'receivedDateTime desc', $top: '50',
    $select: 'id,subject,from,receivedDateTime,isRead,hasAttachments',
  }).toString();
  while (url && out.length < top) {
    const res: Response = await fetch(url, { headers: { authorization: 'Bearer ' + token } });
    if (!res.ok) return out.length ? out : null;
    const j: any = await res.json();
    for (const m of j.value || []) {
      if (!m.from?.emailAddress?.address) continue;
      out.push({ id: m.id, subject: String(m.subject || '(no subject)').slice(0, 200),
        fromName: String(m.from.emailAddress.name || '').slice(0, 80), fromAddress: String(m.from.emailAddress.address).toLowerCase(),
        received: m.receivedDateTime, read: Boolean(m.isRead), attach: Boolean(m.hasAttachments) });
    }
    url = j['@odata.nextLink'] || null;
  }
  return out.slice(0, top);
}

// Moves one message to Deleted Items, where Outlook keeps it recoverable. Never a permanent delete.
export async function moveToDeleted(token: string, box: string, id: string): Promise<boolean> {
  const res = await fetch(base(box) + '/messages/' + encodeURIComponent(id) + '/move', {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ destinationId: 'deleteditems' }),
  });
  return res.ok;
}
