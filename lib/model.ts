// Server-only. The one place the board talks to the AI model, so the vendor can be swapped here.
// Reads AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_DEPLOYMENT and AZURE_OPENAI_API_KEY from the server environment.
export type Msg = { role: 'system' | 'user' | 'assistant'; content: string };
export type Answer = { ok: boolean; status: number; text: string; model: string; inTok: number; outTok: number; cut?: boolean };

// Published rate for the deployed model on the US data zone tier, dollars per million tokens.
export const RATE = { input: 2.2, output: 11 };

export async function askModel(messages: Msg[], maxTokens = 32000, json = false): Promise<Answer> {
  const endpoint = (process.env.AZURE_OPENAI_ENDPOINT || '').replace(/\/+$/, '');
  const deployment = process.env.AZURE_OPENAI_DEPLOYMENT || '';
  const key = process.env.AZURE_OPENAI_API_KEY || '';
  const none = { model: '', inTok: 0, outTok: 0 };
  if (!endpoint || !deployment || !key) return { ok: false, status: 0, text: 'The model settings are missing on the server.', ...none };
  const headers = { 'content-type': 'application/json', 'api-key': key };
  const payload: any = { model: deployment, messages, max_completion_tokens: maxTokens };
  if (json) payload.response_format = { type: 'json_object' };
  const body = JSON.stringify(payload);
  let res: Response;
  try {
    res = await fetch(endpoint + '/openai/v1/chat/completions', { method: 'POST', headers, body });
    if (res.status === 404) {
      res = await fetch(endpoint + '/openai/deployments/' + encodeURIComponent(deployment) + '/chat/completions?api-version=2024-10-21', { method: 'POST', headers, body });
    }
  } catch {
    return { ok: false, status: 0, text: 'The model could not be reached.', ...none };
  }
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, status: res.status, text: String(j?.error?.message || 'The model refused the request.').slice(0, 300), ...none };
  return {
    ok: true, status: res.status, text: String(j?.choices?.[0]?.message?.content || ''), model: String(j?.model || ''),
    inTok: Number(j?.usage?.prompt_tokens || 0), outTok: Number(j?.usage?.completion_tokens || 0),
    // The model ran out of room mid-answer: what came back is cut off, not finished.
    cut: j?.choices?.[0]?.finish_reason === 'length',
  };
}
