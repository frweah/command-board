// Server-only. The two outside AI services, beside the Azure model in model.ts.
//   Grok, direct from xAI: research, monitoring and fact-checking with live web and X search. Reads XAI_API_KEY.
//   Muse, from Meta: marketing copy and images. Reads META_API_KEY.
// Neither is ever given Zion Voc Rehab or Personal Care work: agents.ts keeps those on the Azure model.
export type Source = { title: string; url: string };
export type Reply = { ok: boolean; status: number; text: string; model: string; inTok: number; outTok: number; sources: Source[] };
const fail = (status: number, text: string): Reply => ({ ok: false, status, text, model: '', inTok: 0, outTok: 0, sources: [] });

export const XAI_MODEL = process.env.XAI_MODEL || 'grok-4.7';
export const MUSE_MODEL = process.env.META_MODEL || 'muse-spark-1.3';
// Rough published rates, dollars per million tokens, for the spend cap. Search calls are billed on top by xAI.
export const XAI_RATE = { input: 3, output: 15 };
export const MUSE_RATE = { input: 1.25, output: 4.25 };

// Grok through xAI's Responses API. With search on, it may look things up on the web and on X before answering.
export async function askGrok(system: string, user: string, search = true, maxTokens = 6000): Promise<Reply> {
  const key = process.env.XAI_API_KEY || '';
  if (!key) return fail(0, 'The xAI key is missing on the server.');
  let res: Response;
  try {
    res = await fetch('https://api.x.ai/v1/responses', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(170000),
      body: JSON.stringify({ model: XAI_MODEL, input: [{ role: 'system', content: system }, { role: 'user', content: user }], max_output_tokens: maxTokens, store: false,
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
  return { ok: true, status: res.status, text, model: String(j.model || XAI_MODEL), inTok: Number(j.usage?.input_tokens || 0), outTok: Number(j.usage?.output_tokens || 0), sources: sources.slice(0, 25),
    ...(res.headers.get('x-zero-data-retention') ? { zdr: res.headers.get('x-zero-data-retention') } : {}) } as Reply;
}

const META = 'https://api.meta.ai/v1';
// Muse through Meta's OpenAI-style chat endpoint.
export async function askMuse(system: string, user: string, json = false, maxTokens = 4000): Promise<Reply> {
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
  return { ok: true, status: res.status, text: String(j.choices?.[0]?.message?.content || ''), model: String(j.model || MUSE_MODEL), inTok: Number(j.usage?.prompt_tokens || 0), outTok: Number(j.usage?.completion_tokens || 0), sources: [] };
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
