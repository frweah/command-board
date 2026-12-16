// A schema that shows an answer instead of a choice gets that answer back every time.
//
// The reviewer's schema was written as `"needs_owner": true`, where every other field in the same block
// offers its options — "pass | needs_revision | blocked", "Critical | High | Normal | Low". The model copied
// the literal. For two days it returned true on all 77 items it reviewed, the gate that depends on a false
// never opened once, and nothing looked wrong: fail-closed and never-asked are the same shape from outside.
//
// So: inside an "Output schema" block, a field may not be a bare true or false. Write `true | false`.
import { readFileSync } from 'node:fs';

const src = readFileSync('lib/prompts.ts', 'utf8');
const blocks = [...src.matchAll(/Output schema\s*\{[\s\S]*?\n\}/g)].map((m) => m[0]);
if (!blocks.length) { console.error('FAIL  no Output schema blocks found in lib/prompts.ts — has the shape changed?'); process.exit(1); }

let bad = 0;
for (const block of blocks) {
  for (const [line, field, value] of [...block.matchAll(/^\s*"([a-z_]+)":\s*(true|false)\s*,?\s*$/gim)].map((m) => [m[0], m[1], m[2]])) {
    bad++;
    console.error(`FAIL  "${field}" is written as a fixed ${value}. A model copies the schema, so it will answer ${value} every time. Write: "${field}": true | false`);
  }
}
console.log(blocks.length + ' schema block(s) checked');
if (bad) { console.error(`\n${bad} field(s) show an answer where they should offer a choice.`); process.exit(1); }
console.log('every boolean field offers both answers');
