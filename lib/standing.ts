// Tier 2: a draft clears without the owner only when it matches a template the owner approved, word for word
// apart from the {placeholders}. Entity and category alone are never enough.
export type Standing = { id?: string; entity: string; category: string; template: string; recipient_class: string; approved_at: string | null; revoked_at: string | null };

const squash = (s: string) => s.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A placeholder accepts one short value: at most 40 characters, one line, no sentence break. A name, a date, a time.
// That keeps a filled value from carrying a second sentence; it cannot judge what a short value says.
export function matchesTemplate(draft: string, template: string) {
  const t = squash(template);
  if (!t || !/\{[a-z_ ]+\}/i.test(t) && squash(draft) !== t) return false;
  const pattern = t.split(/(\{[a-z_ ]+\})/i).map((part) => (/^\{[a-z_ ]+\}$/i.test(part) ? '(?:(?![.!?;]\\s)[^\\n]){1,40}?' : esc(part))).join('');
  return new RegExp('^' + pattern + '$').test(squash(draft));
}
export function standingFor(list: Standing[], item: { entity: string; category: string; draft_output: string | null }) {
  return list.find((s) => s.approved_at && !s.revoked_at && s.entity === item.entity && s.category.toLowerCase() === String(item.category).toLowerCase()
    && matchesTemplate(item.draft_output || '', s.template)) || null;
}
