// Which mailbox may speak for which entity. One table, imported by the server that sends and by the screen
// that offers the choice, because this existed twice and two copies of a rule are two rules waiting to differ.
// No imports on purpose: the browser must be able to read this without pulling anything server-side with it.
//
// first = the address used unless another is chosen; 'me' stands for the connected account itself.
// For Zion that is service@zionvocrehab.com, which is the account the microsoft-zion connection signs in as,
// so a Zion message leaves from service@ unless someone deliberately picks office@ or billing@.
export const SENDERS: Record<string, { connection: string; from: string[] }> = {
  'Zion Voc Rehab': { connection: 'microsoft-zion', from: ['me', 'office@zionvocrehab.com', 'billing@zionvocrehab.com'] },
  'Personal Care': { connection: 'microsoft', from: ['info@zionpersonalcareagency.com'] },
  Insurance: { connection: 'microsoft', from: ['contact@axfpro.com'] },
  Mortgage: { connection: 'microsoft', from: ['contact@axfpro.com'] },
  Tax: { connection: 'microsoft', from: ['contact@axfpro.com'] },
  Executive: { connection: 'microsoft', from: ['me'] },
};

export const addresses = (entity: string, account: string) => (SENDERS[entity]?.from || []).map((f) => (f === 'me' ? account : f));
