// Today's window in the owner's time zone, and the shape both calendars are reduced to.
export const TZ = process.env.BOARD_TIME_ZONE || 'America/Denver';
export type Ev = { source: 'Google Calendar' | 'Outlook calendar'; title: string; start: string; end: string; allDay: boolean; location: string };

const offsetMs = (at: Date, tz: string) => {
  const p: any = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(at).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at.getTime() / 1000) * 1000;
};
export function todayWindow(now = new Date(), tz = TZ) {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now);
  const [y, m, d] = ymd.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  const start = new Date(guess - offsetMs(new Date(guess), tz));
  const nextGuess = Date.UTC(y, m - 1, d + 1);
  const end = new Date(nextGuess - offsetMs(new Date(nextGuess), tz));
  return { ymd, start, end };
}
// Timed events that overlap. All-day events never count as a conflict.
export function conflicts(evs: Ev[]) {
  const ms = (x: string) => new Date(x).getTime();
  const t = evs.filter((e) => !e.allDay).sort((a, b) => ms(a.start) - ms(b.start));
  const out: [number, number][] = [];
  for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) {
    if (ms(t[j].start) >= ms(t[i].end)) continue;
    out.push([evs.indexOf(t[i]), evs.indexOf(t[j])]);
  }
  return out;
}
