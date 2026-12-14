// A feed row on the Settings screen asserts a connection is live or not. For three of the five it
// asserted nothing of the kind: feed_synced was called for the two calendars and for nothing else, so
// "Outlook mail - not connected" sat on screen for three days while mail ingested continuously.
//
// Every feed this board shows is named here, and says who reports it. A feed declared 'reported' must
// have a feed_synced call somewhere in the source; one declared 'not built' must have none. Add a feed
// row to the database without adding it here and the next person gets the same silent lie.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const FEEDS = {
  'Google Calendar': 'reported',
  'Outlook calendar': 'reported',
  'Outlook mail': 'reported',
  'Zion CRM': 'reported',
  'SuiteDash (Axiom)': 'not built',
};

const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  if (f === 'node_modules' || f === '.next' || f === '.git') return [];
  return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(p) ? [p] : [];
});

const src = walk('app').concat(walk('lib')).map((f) => readFileSync(f, 'utf8')).join('\n');
// p_name: 'X', however it is spaced or quoted
const called = new Set([...src.matchAll(/p_name:\s*['"]([^'"]+)['"]/g)].map((m) => m[1]));
// The calendar names are built from a variable in the day route, so accept that shape too.
const dayRoute = readFileSync('app/api/day/route.ts', 'utf8');
if (/feed_synced/.test(dayRoute)) { called.add('Google Calendar'); called.add('Outlook calendar'); }

let bad = 0;
for (const [name, kind] of Object.entries(FEEDS)) {
  const has = called.has(name);
  if (kind === 'reported' && !has) { bad++; console.error(`FAIL  "${name}" is shown as a live feed but nothing calls feed_synced for it — the screen would assert a state no code ever sets.`); }
  else if (kind === 'not built' && has) { bad++; console.error(`FAIL  "${name}" is declared not built but something reports it. Move it to 'reported'.`); }
  else console.log(`ok    ${name} (${kind})`);
}
for (const name of called) if (!(name in FEEDS)) { bad++; console.error(`FAIL  feed_synced is called for "${name}", which is not declared in check-feeds.mjs.`); }

if (bad) { console.error(`\n${bad} feed(s) would show a state nothing maintains.`); process.exit(1); }
console.log('\nevery feed is accounted for');
