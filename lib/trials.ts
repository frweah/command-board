// A template on trial. Every time the owner approves an item whose draft matched a template, the board records
// whether he changed a word first. A long clean run is evidence the template is ready; it releases nothing by
// itself, and only the owner sets approved_at on the template.
import type { SupabaseClient } from '@supabase/supabase-js';
import { standingFor, type Standing } from './standing';

export async function scoreTrials(sb: SupabaseClient, tenant: string, settings: any, standing: Standing[]) {
  const onTrial = standing.filter((s) => !s.approved_at && !s.revoked_at);
  if (!onTrial.length) return;
  let q = sb.from('work_items').select('item_id,entity,category,draft_output,agent_draft,updated_at')
    .eq('tenant_id', tenant).in('status', ['Approved', 'Completed']).not('agent_draft', 'is', null)
    .order('updated_at').limit(100);
  if (settings.trials_scored_through) q = q.gt('updated_at', settings.trials_scored_through);
  const { data: done } = await q;
  if (!done?.length) return;
  // The template is matched against what the AGENT wrote, which is the thing being judged. Whether the owner
  // then changed it is the result. An agent draft that matched no template is not a trial at all.
  const byId: Record<string, { clean: number; edits: number; approvals: number; last: string }> = {};
  for (const it of done) {
    const s = standingFor(onTrial, { entity: it.entity, category: it.category, draft_output: it.agent_draft });
    if (!s?.id) continue;
    const b = (byId[s.id] ||= { clean: 0, edits: 0, approvals: 0, last: it.updated_at });
    b.approvals++;
    b.last = it.updated_at;
    if (String(it.draft_output || '').trim() === String(it.agent_draft || '').trim()) b.clean++;
    else { b.edits++; b.clean = -1; } // an edit breaks the run: the streak restarts from this point
  }
  for (const [id, b] of Object.entries(byId)) {
    const { data: row } = await sb.from('template_trials').select('*').eq('approval_id', id).maybeSingle();
    const streak = b.clean < 0 ? 0 : Number(row?.clean_streak || 0) + b.clean;
    await sb.from('template_trials').upsert({
      approval_id: id, tenant_id: tenant,
      clean_streak: streak,
      best_streak: Math.max(Number(row?.best_streak || 0), streak),
      edits: Number(row?.edits || 0) + b.edits,
      approvals: Number(row?.approvals || 0) + b.approvals,
      last_approved_at: b.last, updated_at: new Date().toISOString(),
    }, { onConflict: 'approval_id' });
  }
  const newest = done.reduce((m: string, it: any) => (it.updated_at > m ? it.updated_at : m), String(settings.trials_scored_through || ''));
  if (newest) await sb.from('tenant_settings').update({ trials_scored_through: newest }).eq('tenant_id', tenant);
}
