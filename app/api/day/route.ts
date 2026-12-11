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
  await Promise.all([read('Google Calendar', () => googleEvents(m.sb, tenant, start, end)), read('Outlook calendar', () => outlookEvents(m.sb, tenant, start, end))]);
  events.sort((a, b) => (a.allDay === b.allDay ? new Date(a.start).getTime() - new Date(b.start).getTime() : a.allDay ? -1 : 1));
  return Response.json({ ok: true, day: ymd, timeZone: TZ, events, conflicts: conflicts(events), feeds });
}
