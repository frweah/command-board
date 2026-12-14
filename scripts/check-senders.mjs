// Which mailbox speaks for which entity lived in two files — lib/send.ts and app/page.tsx — and a change to
// one would not have reached the other. It lives in lib/senders.ts now, and this keeps it there.
//
// The thing being looked for is a sender TABLE, not any address: the Settings screen legitimately prints
// "Agency — francis@weahagency.com" as a label, and a check that failed on that would be turned off within
// a week. A table is the pairing of a connection with a list of from-addresses, and that is what is matched.
import { readFileSync } from 'node:fs';

const TABLE = /connection:\s*['"]microsoft[^'"]*['"][\s\S]{0,80}?from:\s*\[/;
let bad = 0;

for (const f of ['lib/send.ts', 'app/page.tsx']) {
  const src = readFileSync(f, 'utf8');
  if (TABLE.test(src)) { bad++; console.error(`FAIL  ${f} declares its own connection-to-mailbox table. That belongs in lib/senders.ts, which both files import.`); }
  else if (!/from ['"](\.\/senders|@\/lib\/senders)['"]/.test(src)) { bad++; console.error(`FAIL  ${f} does not import the shared sender table.`); }
  else console.log(`ok    ${f} reads lib/senders.ts and declares no table of its own`);
}

const zion = readFileSync('lib/senders.ts', 'utf8').match(/'Zion Voc Rehab':\s*\{[^}]*\}/)?.[0] || '';
if (!/connection:\s*'microsoft-zion'/.test(zion)) { bad++; console.error('FAIL  Zion Voc Rehab must send through the microsoft-zion connection.'); }
else if (!/from:\s*\['me'/.test(zion)) { bad++; console.error("FAIL  Zion's default sender must be 'me', the connected account — service@zionvocrehab.com. Any other address first silently changes which mailbox Zion mail leaves from."); }
else console.log('ok    Zion sends through microsoft-zion, defaulting to the connected account');

if (bad) { console.error(`\n${bad} problem(s) with who may send for whom.`); process.exit(1); }
console.log('\nsenders live in one place');
