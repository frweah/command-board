// What must still stop a draft, and the one thing that no longer does.
//
// channel_consent used to be a blocking failure on every external item, because consent records are not
// connected and the check could never pass. needPerson was therefore never empty, every external item
// escalated, and the owner's standing approvals could never fire. It is a flag on email now.
//
// Everything below is a rail the owner asked for by name. If one of these stops blocking, this fails the
// build. Run: npx tsx scripts/check-rule-severity.ts
import { runRules, type Rule } from '../lib/rules';

const rules: Rule[] = [
  { entity: 'All', rule_key: 'channel_consent', description: 'consent', severity: 'block' },
  { entity: 'All', rule_key: 'no_verify_marker', description: 'verify', severity: 'block' },
  { entity: 'All', rule_key: 'texting_hours', description: 'hours', severity: 'block' },
  { entity: 'Zion Voc Rehab', rule_key: 'zion_sender', description: 'sender', severity: 'block' },
  { entity: 'Zion Voc Rehab', rule_key: 'warrants_check', description: 'warrants', severity: 'block' },
  { entity: 'Tax', rule_key: 'consent_covers_use', description: 'tax consent', severity: 'block' },
  { entity: 'Insurance', rule_key: 'licensed_signoff', description: 'licensed', severity: 'block' },
  { entity: 'Insurance', rule_key: 'no_card_numbers', description: 'card', severity: 'block' },
  { entity: 'Mortgage', rule_key: 'no_rate_terms', description: 'rates', severity: 'block' },
];
const clean = 'Hi Ana,\n\nYou are confirmed for Tuesday at 2pm.\n\nFrancis';
const blocks = (c: any) => runRules(rules, { itemText: '', ...c }).filter((r) => !r.passed && r.severity === 'block').map((r) => r.rule_key);

type Case = { what: string; ctx: any; must: string[]; mustNot?: string[] };
const cases: Case[] = [
  { what: 'a text still needs consent on the record', must: ['channel_consent', 'texting_hours'],
    ctx: { entity: 'Zion Voc Rehab', category: 'Appointment confirmation', external: true, channel: 'sms', draft: clean } },
  { what: 'a USOR payment follow-up still checks the warrants', must: ['warrants_check'],
    ctx: { entity: 'Zion Voc Rehab', category: 'Payment follow-up', external: true, channel: 'email', draft: clean } },
  { what: 'tax mail still needs consent for the use', must: ['consent_covers_use'],
    ctx: { entity: 'Tax', category: 'Appointment confirmation', external: true, channel: 'email', draft: clean } },
  { what: 'an insurance quote still needs licensed sign-off', must: ['licensed_signoff'],
    ctx: { entity: 'Insurance', category: 'Quote', external: true, channel: 'email', draft: clean } },
  { what: 'a card number still stops a draft', must: ['no_card_numbers'],
    ctx: { entity: 'Insurance', category: 'x', external: true, channel: 'email', draft: 'Card 4111 1111 1111 1111' } },
  { what: 'rate wording still stops a mortgage draft', must: ['no_rate_terms'],
    ctx: { entity: 'Mortgage', category: 'x', external: true, channel: 'email', draft: 'Your APR would be 6.25%.' } },
  { what: 'an unfilled [VERIFY:] marker still stops a draft', must: ['no_verify_marker'],
    ctx: { entity: 'Zion Voc Rehab', category: 'x', external: true, channel: 'email', draft: 'Hi [VERIFY: name]' } },
  { what: 'an ordinary email is no longer blocked by a check that cannot pass', must: [], mustNot: ['channel_consent', 'zion_sender'],
    ctx: { entity: 'Zion Voc Rehab', category: 'Appointment confirmation', external: true, channel: 'email', draft: clean } },
];

let bad = 0;
for (const c of cases) {
  const got = blocks(c.ctx);
  const missing = c.must.filter((k) => !got.includes(k));
  const present = (c.mustNot || []).filter((k) => got.includes(k));
  if (missing.length || present.length) {
    bad++;
    console.error('FAIL  ' + c.what + (missing.length ? ' — no longer blocking: ' + missing.join(',') : '') + (present.length ? ' — still blocking: ' + present.join(',') : ''));
  } else console.log('ok    ' + c.what);
}
if (bad) { console.error('\n' + bad + ' rail(s) changed. A rail the owner asked for must not stop blocking.'); process.exit(1); }
console.log('\nall rails hold');
