// Server-only. The two outside AI services, beside the Azure model in model.ts.
//   Grok, direct from xAI: research, monitoring and fact-checking with live web and X search. Reads XAI_API_KEY.
//   Muse, from Meta: marketing copy and images. Reads META_API_KEY.
// Neither is ever given Zion Voc Rehab or Personal Care work: agents.ts keeps those on the Azure model.
export type Source = { title: string; url: string };
export type Reply = { ok: boolean; status: number; text: string; model: string; inTok: number; outTok: number; sources: Source[]; cut?: boolean };
const fail = (status: number, text: string): Reply => ({ ok: false, status, text, model: '', inTok: 0, outTok: 0, sources: [] });

export const XAI_MODEL = process.env.XAI_MODEL || 'grok-4.7';
// A cheaper Grok for watches and fact-checks. Falls back to the main model when none is set.
export const XAI_LIGHT_MODEL = process.env.XAI_LIGHT_MODEL || XAI_MODEL;
export const MUSE_MODEL = process.env.META_MODEL || 'muse-spark-1.3';
// xAI's list price for Grok 4.7 below 200,000 prompt tokens, dollars per million tokens (checked 11 Dec 2026).
// Each web or X search is billed on top at about half a cent; that fee is not counted here.
export const XAI_RATE = { input: 2, output: 6 };
export const XAI_LIGHT_RATE = { input: Number(process.env.XAI_LIGHT_IN || XAI_RATE.input), output: Number(process.env.XAI_LIGHT_OUT || XAI_RATE.output) };
export const MUSE_RATE = { input: 1.25, output: 4.25 };

// Grok through xAI's Responses API. With search on, it may look things up on the web and on X before answering.
export async function askGrok(system: string, user: string, search = true, maxTokens = 32000, model = XAI_MODEL): Promise<Reply> {
  const key = process.env.XAI_API_KEY || '';
  if (!key) return fail(0, 'The xAI key is missing on the server.');
  let res: Response;
  try {
    res = await fetch('https://api.x.ai/v1/responses', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(270000),
      body: JSON.stringify({ model, input: [{ role: 'system', content: system }, { role: 'user', content: user }], max_output_tokens: maxTokens, store: false,
        ...(search ? { tools: [{ type: 'web_search' }, { type: 'x_search' }] } : {}) }),
    });
  } catch { return fail(0, 'xAI could not be reached.'); }
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) return fail(res.status, String(j?.error?.message || j?.error || 'xAI refused the request.').slice(0, 300));
  let text = ''; const sources: Source[] = [];
  for (const o of j.output || []) {
    if (o.type !== 'message') continue;
    for (const c of o.content || []) {
      if (c.type === 'output_text') text += c.text || '';
      for (const a of c.annotations || []) if (a.url && !sources.some((s) => s.url === a.url)) sources.push({ title: String(a.title || '').slice(0, 120), url: String(a.url).slice(0, 500) });
    }
  }
  for (const u of j.citations || []) { const url = typeof u === 'string' ? u : u?.url; if (url && !sources.some((s) => s.url === url)) sources.push({ title: '', url: String(url).slice(0, 500) }); }
  const cut = j.status === 'incomplete' || String(j.incomplete_details?.reason || '') === 'max_output_tokens';
  return { ok: true, status: res.status, text, model: String(j.model || model), inTok: Number(j.usage?.input_tokens || 0), outTok: Number(j.usage?.output_tokens || 0), sources: sources.slice(0, 25), cut,
    ...(res.headers.get('x-zero-data-retention') ? { zdr: res.headers.get('x-zero-data-retention') } : {}) } as Reply;
}

const META = 'https://api.meta.ai/v1';
// Muse through Meta's OpenAI-style chat endpoint.
export async function askMuse(system: string, user: string, json = false, maxTokens = 8000): Promise<Reply> {
  const key = process.env.META_API_KEY || '';
  if (!key) return fail(0, 'The Meta key is missing on the server.');
  let res: Response;
  try {
    res = await fetch(META + '/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ model: MUSE_MODEL, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: maxTokens, ...(json ? { response_format: { type: 'json_object' } } : {}) }),
    });
  } catch { return fail(0, 'Meta could not be reached.'); }
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) return fail(res.status, String(j?.error?.message || j?.error || 'Meta refused the request.').slice(0, 300));
  return { cut: j.choices?.[0]?.finish_reason === 'length', ok: true, status: res.status, text: String(j.choices?.[0]?.message?.content || ''), model: String(j.model || MUSE_MODEL), inTok: Number(j.usage?.prompt_tokens || 0), outTok: Number(j.usage?.completion_tokens || 0), sources: [] };
}

// The model names Meta offers this key. Names only.
export async function museModels(): Promise<string[] | null> {
  const key = process.env.META_API_KEY || '';
  if (!key) return null;
  try {
    const res = await fetch(META + '/models', { headers: { authorization: 'Bearer ' + key } });
    if (!res.ok) return null;
    return ((await res.json()).data || []).map((m: any) => String(m.id)).slice(0, 60);
  } catch { return null; }
}

// The model names xAI offers this key. Names only.
export async function grokModels(): Promise<string[] | null> {
  const key = process.env.XAI_API_KEY || '';
  if (!key) return null;
  try {
    const res = await fetch('https://api.x.ai/v1/models', { headers: { authorization: 'Bearer ' + key } });
    if (!res.ok) return null;
    return ((await res.json()).data || []).map((m: any) => String(m.id)).slice(0, 80);
  } catch { return null; }
}
