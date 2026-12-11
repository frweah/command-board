import { member } from '../../../lib/member';
import { conflicts, todayWindow, TZ, type Ev } from '../../../lib/day';
import { googleEvents } from '../../../lib/google';
import { outlookEvents } from '../../../lib/graph';

export const dynamic = 'force-dynamic';

// Today's schedule from both calendars, read live. Nothing from a calendar is written to the database.
export async function POST(req: Request) {
  const m = await member(req);
  if (!m) return Response.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  const { data: tenants } = await m.sb.from('tenants').select('id').limit(1);
  const tenant = tenants?.[0]?.id;
  if (!tenant) return Response.json({ ok: false, message: 'Not a member of any board.' }, { status: 403 });
  const { ymd, start, end } = todayWindow();
  const events: Ev[] = [];
  const feeds: Record<string, { connected: boolean; error?: string }> = {};
  const read = async (name: 'Google Calendar' | 'Outlook calendar', fn: () => Promise<Ev[] | null>) => {
    try {
      const evs = await fn();
      feeds[name] = { connected: evs !== null };
      if (evs) { events.push(...evs); await m.sb.rpc('feed_synced', { p_name: name, p_ok: true }); }
    } catch (e: any) {
      feeds[name] = { connected: true, error: String(e?.message || 'Could not be read.').slice(0, 160) };
      await m.sb.rpc('feed_synced', { p_name: name, p_ok: false });
    }
  };
  // One read covers today and the six days after, so a clash later in the week is caught early.
  const weekEnd = new Date(end.getTime() + 6 * 86400000);
  await Promise.all([read('Google Calendar', () => googleEvents(m.sb, tenant, start, weekEnd)), read('Outlook calendar', () => outlookEvents(m.sb, tenant, start, weekEnd))]);
  const byTime = (a: Ev, b: Ev) => (a.allDay === b.allDay ? new Date(a.start).getTime() - new Date(b.start).getTime() : a.allDay ? -1 : 1);
  events.sort(byTime);

  // Each clash becomes one item for the owner. The item carries times and a pointer, never the event titles.
  let raised = 0;
  const fmt = (s: string, o: Intl.DateTimeFormatOptions) => new Date(s).toLocaleString('en-US', { timeZone: TZ, ...o });
  for (const [i, j] of conflicts(events)) {
    const a = events[i], b = events[j];
    const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(b.start));
    try {
      const { data } = await m.sb.rpc('agent_ingest', {
        p_actor: 'Chief-of-Staff agent', p_escalate: true,
        p_item: {
          entity: 'Executive', category: 'Calendar conflict', priority: dayKey === ymd ? 'High' : 'Normal',
          title: 'Calendar conflict ' + fmt(b.start, { weekday: 'short', month: 'short', day: 'numeric' }) + ': two events overlap at ' + fmt(b.start, { hour: 'numeric', minute: '2-digit' }),
          summary: 'An event from ' + fmt(a.start, { hour: 'numeric', minute: '2-digit' }) + ' to ' + fmt(a.end, { hour: 'numeric', minute: '2-digit' }) + ' (' + a.source + ') overlaps one starting ' + fmt(b.start, { hour: 'numeric', minute: '2-digit' }) + ' (' + b.source + '). Open Executive Day to see both.',
          payload_ref: 'calendar:' + dayKey, source_note: 'Found while reading the calendars.',
          idempotency_key: 'conflict:' + new Date(a.start).toISOString() + ':' + new Date(b.start).toISOString(),
        },
      });
      if (data) raised++;
    } catch { /* a failed write must not take the schedule down */ }
  }

  const today = events.filter((e) => new Date(e.start).getTime() < end.getTime());
  return Response.json({ ok: true, day: ymd, timeZone: TZ, events: today, conflicts: conflicts(today), feeds, raised });
}
