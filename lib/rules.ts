// Coded rule checks. Plain code, no model: this is the layer that does not share the model's blind spots.
// A check code cannot confirm is not the same as a check that failed. Recording the first as a blocking failure
// meant channel_consent failed on every external item forever, needPerson was never empty, and the owner's standing
// approvals were unreachable code. Those carry soft: true and are recorded as a flag - still shown, no longer
// holding an item the owner pre-approved. Anything protecting something real stays blocking: texting consent,
// tax-information consent, licensed sign-off and the warrants check. Approved by the owner, 12 December 2026.
export type Rule = { entity: string; rule_key: string; description: string; severity: 'block' | 'flag' };
export type Result = { rule_key: string; description: string; passed: boolean; detail: string | null; severity: string; fixable: boolean };
import { checkWarrants, type WarrantData } from './warrants';
import type { CrmPayments } from './crm';

type Ctx = { entity: string; category: string; external: boolean; channel: string; draft: string; itemText?: string; warrants?: WarrantData | null; crm?: CrmPayments | null };

const UNCONFIRMED = 'Cannot be confirmed by code yet: ';
const digits = (s: string) => s.replace(/\D/g, '');
function luhn(n: string) {
  let sum = 0, alt = false;
  for (let i = n.length - 1; i >= 0; i--) { let d = +n[i]; if (alt) { d *= 2; if (d > 9) d -= 9; } sum += d; alt = !alt; }
  return sum % 10 === 0;
}
const hasCard = (t: string) => (t.match(/\b(?:\d[ -]?){13,19}\b/g) || []).some((m) => { const d = digits(m); return d.length >= 13 && d.length <= 19 && luhn(d); });
const hasSsn = (t: string) => /\b\d{3}-\d{2}-\d{4}\b/.test(t) || /\b(?:ssn|social security)\D{0,20}\d{9}\b/i.test(t);
const RATE_TERMS = /(\d+(\.\d+)?\s?%|\bAPR\b|interest rate|monthly payment|pre-?approv|pre-?qualif|you (?:are|will be) (?:eligible|approved)|\b\d{2}-year (?:fixed|loan|term)|down payment of)/i;
const HEALTH = /\b(diagnos\w*|medication\w*|prescri\w*|dementia|diabet\w*|seizure\w*|incontinen\w*|wound\w*|catheter\w*|hospice|mental health|disabilit\w*|ICD-?10|symptom\w*)\b/i;
const PAYMENT_FOLLOWUP = /(payment|billing|invoice|warrant|usor|authorization)/i;

// Returns null when a rule does not apply to this item.
function run(key: string, c: Ctx): { passed: boolean; detail: string | null; fixable: boolean; soft?: boolean } | null {
  const t = c.draft || '';
  // Sensitive-data rules read the item's own words as well as the draft. A redraft cannot fix the item, so a person must.
  const it = c.itemText || '';
  const inItem = (found: boolean, what: string) => (found ? { passed: false, detail: what + ' appears in the item itself, not only the draft. Reword the item or handle it outside the board.', fixable: false } : null);
  switch (key) {
    case 'no_verify_marker': return /\[VERIFY:/i.test(t) ? { passed: false, detail: 'The draft still has a [VERIFY: ...] marker.', fixable: false } : { passed: true, detail: null, fixable: true };
    case 'no_card_numbers': return inItem(hasCard(it), 'A card number') || (hasCard(t) ? { passed: false, detail: 'A card number appears in the draft.', fixable: true } : { passed: true, detail: null, fixable: true });
    case 'no_ssn_return_data': return inItem(hasSsn(it), 'A Social Security number') || (hasSsn(t) ? { passed: false, detail: 'A Social Security number appears in the draft.', fixable: true } : { passed: true, detail: null, fixable: true });
    case 'no_rate_terms': { const m = t.match(RATE_TERMS); return m ? { passed: false, detail: 'Rate, payment, term or eligibility wording found: "' + m[0].slice(0, 40) + '".', fixable: true } : { passed: true, detail: null, fixable: true }; }
    case 'no_health_detail': { const mi = it.match(HEALTH); if (mi) return inItem(true, 'Health wording ("' + mi[0].slice(0, 40) + '")'); const m = t.match(HEALTH); return m ? { passed: false, detail: 'Health wording found: "' + m[0].slice(0, 40) + '".', fixable: true } : { passed: true, detail: null, fixable: true }; }
    case 'nmls_disclosure': if (!c.external) return null; return /NMLS/i.test(t) ? { passed: true, detail: null, fixable: true } : { passed: false, detail: 'The NMLS and sponsor disclosure line is missing.', fixable: true };
    case 'zion_sender': if (!c.external) return null; return { passed: false, soft: true, detail: 'Decided at send time: senderFor refuses Zion mail from any mailbox but zionvocrehab.com.', fixable: false };
    case 'warrants_check': if (!c.external || !PAYMENT_FOLLOWUP.test(c.category + ' ' + t)) return null; return { ...checkWarrants(t, c.warrants ?? null, c.crm), fixable: false };
    case 'counselor_copied': if (!c.external) return null; return { passed: false, detail: 'Recipients are typed by a person at send time. Add the counselor in the copy line if they are not the main recipient.', fixable: false };
    case 'licensed_signoff': if (!c.external) return null; return { passed: false, detail: 'Needs sign-off by the license holder.', fixable: false };
    case 'report_consent': if (!/\b(MVR|CLUE|driver report|claims report)\b/i.test(t)) return null; return { passed: false, detail: UNCONFIRMED + 'report consent is not recorded anywhere the board can read.', fixable: false };
    case 'consent_covers_use': if (!c.external) return null; return { passed: false, detail: UNCONFIRMED + 'client consent records are not connected.', fixable: false };
    case 'channel_consent': if (!c.external) return null;
      return c.channel === 'sms'
        ? { passed: false, detail: UNCONFIRMED + 'texting consent is not connected, and a text needs consent on the record.', fixable: false }
        : { passed: false, soft: true, detail: UNCONFIRMED + 'consent records are not connected.', fixable: false };
    case 'texting_hours': if (!c.external || c.channel !== 'sms') return null; return { passed: false, detail: UNCONFIRMED + 'texting is not connected.', fixable: false };
    default: return { passed: false, soft: true, detail: UNCONFIRMED + 'no code exists for this rule.', fixable: false };
  }
}

export function runRules(rules: Rule[], c: Ctx): Result[] {
  const out: Result[] = [];
  for (const r of rules) {
    if (r.entity !== 'All' && r.entity !== c.entity) continue;
    const x = run(r.rule_key, c);
    if (!x) continue;
    const { soft, ...res } = x;
    out.push({ rule_key: r.rule_key, description: r.description, severity: soft && r.severity === 'block' ? 'flag' : r.severity, ...res });
  }
  return out;
}

// Checked before any model sees an item: these never belong in a prompt. Health wording is checked the same way once
// an item is already filed under an entity that has the health rule.
export function neverToModel(text: string, entity: string, rules: Rule[]): string | null {
  if (hasSsn(text)) return 'what looks like a Social Security number';
  if (hasCard(text)) return 'what looks like a card number';
  if (rules.some((r) => r.rule_key === 'no_health_detail' && r.entity === entity) && HEALTH.test(text)) return 'health wording';
  return null;
}

// Failures a redraft can fix. Anything else that fails needs a person.
export const FIXABLE = new Set(['grok_fact_check', 'no_card_numbers', 'no_ssn_return_data', 'no_rate_terms', 'no_health_detail', 'nmls_disclosure']);
