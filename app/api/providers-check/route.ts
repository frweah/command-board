import { member } from '../../../lib/member';
import { askGrok, askMuse, museModels, grokModels, XAI_LIGHT_MODEL } from '../../../lib/providers';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Owner-facing check that both outside AI services answer with the keys saved on the server. Returns no key material.
export async function POST(req: Request) {
  const m = await member(req);
  if (!m) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  const { data: tenants } = await m.sb.from('tenants').select('id').limit(1);
  if (!tenants?.length) return Response.json({ ok: false, message: 'Not a member of any board.' }, { status: 403 });
  // The Grok test runs without search, so it costs a fraction of a cent.
  const [grok, muse, models, gmodels] = await Promise.all([
    askGrok('Answer in one word.', 'Reply with the single word: ready', false, 50),
    askMuse('Answer in one word.', 'Reply with the single word: ready', false, 50),
    museModels(),
    grokModels(),
  ]);
  return Response.json({
    ok: true,
    grok: { ok: grok.ok, model: grok.model, message: grok.ok ? grok.text.slice(0, 300) : grok.text, sources: grok.sources.length, zdr: (grok as any).zdr || 'not reported', models: gmodels, light: XAI_LIGHT_MODEL },
    muse: { ok: muse.ok, model: muse.model, message: muse.ok ? muse.text.slice(0, 80) : muse.text, models },
  });
}
