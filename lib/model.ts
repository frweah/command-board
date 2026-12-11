// Server-only. The one place the board talks to the AI model, so the vendor can be swapped here.
// Reads AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_DEPLOYMENT and AZURE_OPENAI_API_KEY from the server environment.
export type Msg = { role: 'system' | 'user' | 'assistant'; content: string };

export async function askModel(messages: Msg[], maxTokens = 800): Promise<{ ok: boolean; status: number; text: string; model: string }> {
  const endpoint = (process.env.AZURE_OPENAI_ENDPOINT || '').replace(/\/+$/, '');
  const deployment = process.env.AZURE_OPENAI_DEPLOYMENT || '';
  const key = process.env.AZURE_OPENAI_API_KEY || '';
  if (!endpoint || !deployment || !key) return { ok: false, status: 0, text: 'The model settings are missing on the server.', model: '' };
  const headers = { 'content-type': 'application/json', 'api-key': key };
  const body = JSON.stringify({ model: deployment, messages, max_completion_tokens: maxTokens });
  let res = await fetch(endpoint + '/openai/v1/chat/completions', { method: 'POST', headers, body });
  if (res.status === 404) {
    res = await fetch(endpoint + '/openai/deployments/' + encodeURIComponent(deployment) + '/chat/completions?api-version=2024-10-21', { method: 'POST', headers, body });
  }
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, status: res.status, text: String(json?.error?.message || 'The model refused the request.').slice(0, 300), model: '' };
  return { ok: true, status: res.status, text: String(json?.choices?.[0]?.message?.content || ''), model: String(json?.model || '') };
}
