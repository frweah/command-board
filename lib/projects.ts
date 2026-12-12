// A project: one request, several steps, one deliverable. The parent holds the plan and waits. Each step is an
// ordinary work item that goes through the same drafting, rule checks and review as anything else, so nothing
// here weakens a guard. Steps run one at a time, each able to use what the last one produced.
import type { SupabaseClient } from '@supabase/supabase-js';

export type Step = { agent: string; produces: string; needs_previous?: boolean };
export type Plan = { deliverable: string; steps: Step[] };
export const DONE = ['Completed', 'Approved', 'Filed'];
const clip = (s: any, n: number) => String(s ?? '').slice(0, n);

export type Child = { item_id: string; step_no: number; status: string; draft_output: string | null; assigned_executor: string | null; title: string };

export async function childrenOf(sb: SupabaseClient, parent: string): Promise<Child[]> {
  const { data } = await sb.from('work_items').select('item_id,step_no,status,draft_output,assigned_executor,title')
    .eq('parent_item', parent).order('step_no');
  return (data || []) as Child[];
}

// Raises the next step as its own item, already handed to the agent the plan named.
export async function raiseStep(sb: SupabaseClient, parent: any, plan: Plan, n: number, triager: string, previous: Child[]): Promise<{ ok: boolean; why: string }> {
  const step = plan.steps[n - 1];
  if (!step) return { ok: false, why: 'there is no step ' + n };
  const earlier = step.needs_previous && previous.length
    ? '\n\nWHAT THE EARLIER STEPS PRODUCED. Use it; do not repeat it back.\n' + previous.map((c) =>
        '--- step ' + c.step_no + ', which was asked to produce: ' + clip(plan.steps[c.step_no - 1]?.produces, 300) + '\n' + clip(c.draft_output, 40000)).join('\n\n')
    : '';
  const { data: id, error } = await sb.rpc('agent_ingest', {
    p_actor: 'Chief-of-Staff agent', p_escalate: false,
    p_item: {
      entity: parent.entity, category: 'Project step', priority: parent.priority, tier: 1, external: false,
      title: ('Step ' + n + ' of ' + plan.steps.length + ': ' + clip(step.produces, 120)).slice(0, 200),
      summary: 'Part of the project "' + clip(parent.title, 120) + '".\n\nWHAT THIS STEP MUST PRODUCE\n' + clip(step.produces, 2000)
        + '\n\nTHE WHOLE REQUEST, for context\n' + clip(parent.summary, 4000) + earlier,
      source_note: 'Step ' + n + ' of a project. Its output goes into the project, not to anyone outside.',
      parent_item: parent.item_id, step_no: n,
      idempotency_key: 'project:' + parent.item_id + ':step:' + n,
    },
  });
  if (error) return { ok: false, why: error.message };
  if (!id) return { ok: false, why: 'step ' + n + ' was already raised' };
  const { error: e2 } = await sb.rpc('agent_step', { p_item: id, p_actor: triager, p_from: 'Ingested', p_patch: { status: 'Queued', assigned_executor: step.agent }, p_checks: null });
  return e2 ? { ok: false, why: e2.message } : { ok: true, why: 'step ' + n + ' handed to ' + step.agent };
}
