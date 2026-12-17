'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { SENDERS, addresses } from '@/lib/senders';
import { Inbox, Activity, AlertCircle, CheckCircle2, LayoutGrid, Clock, PenLine, Settings as Gear, Plus, User, SlidersHorizontal, ListChecks, Bot } from 'lucide-react';

type Item = any;

// The stripe down the left of a card means one thing only: how urgent the item is.
// Entity is named in its own chip, so the stripe never has to carry it as well.
const PRI_COLOR: Record<string, string> = { Critical: '#B42318', High: '#D44400', Normal: '#00C1D4', Low: '#D8E0EB' };
const tint = (hex: string, a: number) => {
  const h = (hex || '#475467').replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
  return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
};
const initials = (e: string) => (e || '').split('@')[0].split(/[._-]/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || 'ME';

const GROUPS: Record<string, { label: string; color: string; Icon: any }> = {
  needs_you: { label: 'Needs you', color: '#B42318', Icon: Inbox },
  with_agents: { label: 'With agents', color: '#175CD3', Icon: Activity },
  in_review: { label: 'In review', color: '#6941C6', Icon: AlertCircle },
  cleared: { label: 'Cleared', color: '#067647', Icon: CheckCircle2 },
};
// What the sidebar segments by. One dimension - whose business is this - so an item lands in exactly one
// place. An email and a task about the same business sit together, which is the point: email is where a
// thing arrived, not what it is about. Axiom covers the agency: insurance, mortgage and tax.
const BUSINESS: { key: string; label: string; entities: string[] }[] = [
  { key: 'axiom', label: 'Axiom', entities: ['Insurance', 'Mortgage', 'Tax'] },
  { key: 'vocrehab', label: 'Voc Rehab', entities: ['Zion Voc Rehab'] },
  { key: 'care', label: 'Personal Care', entities: ['Personal Care'] },
  { key: 'wsa', label: 'Wasatch Sports', entities: ['Wasatch Sports Academy'] },
  { key: 'personal', label: 'Personal', entities: ['Executive', 'Books'] },
];
// Entity to business. An entity nobody mapped falls to 'rest' and the sidebar grows a row for it, so a new
// business added to the board appears somewhere visible instead of quietly joining one it has nothing to do with.
const BIZ_OF = new Map<string, string>(BUSINESS.flatMap((b) => b.entities.map((e) => [e, b.key] as [string, string])));
const VIEWS: [string, string, any][] = [['board', 'Board', LayoutGrid], ['log', 'Activity log', Clock], ['day', 'Executive Day', PenLine]];
const TITLES: Record<string, string> = { day: 'Executive Day', needs: 'Needs you', board: 'Board', log: 'Activity log', settings: 'Settings', mine: 'My list', agents: 'Agents' };
const STATUS_COLOR: Record<string, string> = {
  Ingested: '#667085', Queued: '#475467', 'In Progress': '#175CD3', 'Pending Review': '#6941C6',
  'Needs Revision': '#C4320A', Approved: '#067647', Completed: '#344054', Filed: '#98A2B3', 'Escalated to Founder': '#B42318',
};
const PRIORITIES = ['Critical', 'High', 'Normal', 'Low'];

function age(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'now';
  if (m < 60) return m + ' min';
  if (m < 1440) return Math.round(m / 60) + ' h';
  return Math.round(m / 1440) + ' d';
}
function when(iso: string) {
  return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export default function Page() {
  const [session, setSession] = useState<any>(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return (
    <div className='login col' aria-busy='true'>
      <span className='lab' role='status'>Loading…</span>
      <span className='skel' style={{ width: '60%', height: 20 }} /><span className='skel' style={{ width: '100%' }} /><span className='skel' style={{ width: '80%' }} />
    </div>
  );
  if (!session) return <Login />;
  return <Board email={session.user.email} />;
}

function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<{ error: any }>, ok: string) => {
    setBusy(true); setMsg('');
    const { error } = await fn();
    setMsg(error ? error.message : ok);
    setBusy(false);
  };
  const here = typeof window === 'undefined' ? undefined : window.location.origin;
  return (
    <div className='login box'>
      <h1 style={{ fontSize: 24 }}>Command Board</h1>
      <p className='muted'>Sign in with an address that has been added as a member.</p>
      <button className='btn dark' disabled={busy}
        onClick={() => run(() => supabase.auth.signInWithOAuth({ provider: 'azure', options: { scopes: 'email', redirectTo: here } }), '')}>
        Sign in with Microsoft
      </button>
      <p className='note'>Microsoft sign-in works once it is switched on in Supabase. Until then, use email below.</p>
      <div className='col'>
        <label className='lab' htmlFor='em'>Email</label>
        <input id='em' className='fld' type='email' value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div className='col'>
        <label className='lab' htmlFor='pw'>Password</label>
        <input id='pw' className='fld' type='password' value={password} onChange={(e) => setPassword(e.target.value)} />
      </div>
      <div className='row'>
        <button className='btn go' disabled={busy || !email || !password}
          onClick={() => run(() => supabase.auth.signInWithPassword({ email, password }), '')}>Sign in</button>
        <button className='btn' disabled={busy || !email || password.length < 10}
          onClick={() => run(() => supabase.auth.signUp({ email, password, options: { emailRedirectTo: here } }),
            'Check your email and open the confirmation link, then sign in here.')}>Create password</button>
      </div>
      <p className='note'>A new password needs at least 10 characters.</p>
      {msg && <p className='err' role='status'>{msg}</p>}
    </div>
  );
}

function Board({ email }: { email: string }) {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState('needs');
  const [mode, setMode] = useState('pipeline');
  const [fEntity, setFEntity] = useState('All');
  const [fBiz, setFBiz] = useState('All');
  const [fAgent, setFAgent] = useState('All');
  const [fStatus, setFStatus] = useState('All');
  const [fPriority, setFPriority] = useState('All');
  const [sel, setSel] = useState<string>('');
  const [ans, setAns] = useState<Record<string, string>>({});
  const [cap, setCap] = useState('');
  const [mc, setMc] = useState('');
  const [agentNote, setAgentNote] = useState('');
  const [spend, setSpend] = useState('');
  const [msNote, setMsNote] = useState('');
  const [gNote, setGNote] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [sa, setSa] = useState({ entity: '', category: '', recipient_class: '', template: '' });
  const [np, setNp] = useState({ email: '', role: 'delegate' });
  const [wq, setWq] = useState('');
  const [boxes, setBoxes] = useState<any>(null);
  const [wr, setWr] = useState<any>(null);
  const [sn, setSn] = useState('');
  const [mr, setMr] = useState('');
  const [pc, setPc] = useState<any>(null);
  const [wt, setWt] = useState({ topic: '', entity: 'Executive', every_hours: 24 });
  const [wn, setWn] = useState('');
  const [ca, setCa] = useState({ name: '', instructions: '', engine: 'grok-light', home_entity: 'Executive' });
  const [openAgent, setOpenAgent] = useState('');
  const [ne, setNe] = useState('');
  const [rt, setRt] = useState({ agent: '', title: '', instruction: '', every_hours: 168, entity: 'Executive' });
  const [rn, setRn] = useState('');
  const [un, setUn] = useState<{ ready: boolean; message: string } | null>(null);
  const [cl, setCl] = useState('');
  const [pj, setPj] = useState('');
  const [pjn, setPjn] = useState('');
  useEffect(() => { (async () => { try { const { data } = await supabase.auth.getSession(); const r = await fetch('/api/unattended', { headers: { authorization: 'Bearer ' + (data.session?.access_token || '') } }); const j = await r.json(); if (j.ok) setUn({ ready: j.ready, message: j.message }); } catch { /* shown as unknown */ } })(); }, []);
  const [day, setDay] = useState<any>(null);
  const [q, setQ] = useState('');
  const [fActor, setFActor] = useState('All');

  // What the board looked like at the last poll. The poll runs every 30 seconds whether or not anything
  // has moved, and handing React a fresh object each time re-rendered every card: that was the flicker.
  const seen = useRef('');
  const load = useCallback(async () => {
    const [tenants, entities, actors, statuses, transitions, items, log, rules, feeds, settings, conns, fails, standing, people, promo, sent, watches, customs, routines, spend, trials, questions] = await Promise.all([
      supabase.from('tenants').select('*').limit(1),
      supabase.from('entities').select('*').eq('active', true).order('sort'),
      supabase.from('actors').select('*').eq('active', true).order('name'),
      supabase.from('statuses').select('*').order('sort'),
      supabase.from('status_transitions').select('*'),
      supabase.from('work_items').select('*').order('updated_at', { ascending: false }).limit(1000),
      supabase.from('agent_audit_log').select('*').order('id', { ascending: false }).limit(500),
      supabase.from('rule_checks').select('*').order('entity'),
      supabase.from('feeds').select('*').order('name'),
      supabase.from('tenant_settings').select('*').limit(1),
      supabase.from('connections').select('name,account,updated_at'),
      supabase.from('check_results').select('item_id').eq('passed', false).eq('superseded', false).eq('severity', 'block'),
      supabase.from('standing_approvals').select('*').is('revoked_at', null).order('approved_at', { ascending: false }),
      supabase.from('members').select('email,role').order('email'),
      supabase.rpc('promotion_candidates'),
      supabase.from('dispatches').select('*').order('created_at', { ascending: false }).limit(25),
      supabase.from('watches').select('*').order('created_at'),
      supabase.from('actors').select('*').eq('role', 'custom').order('name'),
      supabase.from('routines').select('*').order('created_at'),
      supabase.rpc('spend_board', { p_days: 7 }),
      supabase.from('template_trials').select('*'),
      supabase.from('item_questions').select('*').order('asked_at'),
    ]);
    const bad = [tenants, entities, actors, statuses, transitions, items, log, rules, feeds, settings].find((r) => r.error);
    if (bad) { setErr(bad.error!.message); return; }
    // Anything that can change what is on screen goes into the signature. Everything else is counted,
    // so an added or removed row still shows, without stringifying a thousand items twice a minute.
    const sig = JSON.stringify([
      (items.data || []).map((i: any) => [i.item_id, i.status, i.tier, i.priority, i.title, i.updated_at, i.draft_output ? 1 : 0]),
      (questions.data || []).map((q: any) => [q.id, q.answer]),
      (log.data || [])[0]?.id ?? null,
      (fails.data || []).map((r: any) => r.item_id).sort(),
      settings.data?.[0] ?? null,
      [entities, actors, statuses, transitions, rules, feeds, conns, standing, people, promo, sent, watches, customs, routines, trials]
        .map((r: any) => (r.data || []).length),
      spend.data ?? null,
    ]);
    if (sig === seen.current) return;
    seen.current = sig;
    setD({
      tenant: tenants.data![0], entities: entities.data, actors: actors.data, statuses: statuses.data,
      transitions: transitions.data, items: items.data, log: log.data, rules: rules.data, feeds: feeds.data, settings: settings.data![0], conns: conns.data || [], standing: standing.data || [], people: people.data || [], promo: promo.data || [], sent: sent.data || [], watches: watches.data || [], customs: customs.data || [], routines: routines.data || [], spend: spend.data || null, trials: trials.data || [], questions: questions.data || [],
      fails: (fails.data || []).reduce((m: Record<string, number>, r: any) => { m[r.item_id] = (m[r.item_id] || 0) + 1; return m; }, {}),
    });
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);

  // New mail is looked for every five minutes while the board is open and the reader is on.
  const mailOn = Boolean(d?.settings?.mail_reader?.length) && !d?.settings?.agents_paused;
  useEffect(() => {
    if (!mailOn) return;
    const go = async () => { try { const { data } = await supabase.auth.getSession(); const r = await fetch('/api/mail/sync', { method: 'POST', headers: { authorization: 'Bearer ' + (data.session?.access_token || '') } }); const j = await r.json(); if (j.added) load(); } catch { /* next round */ } };
    go(); const t = setInterval(go, 300000); return () => clearInterval(t);
  }, [mailOn, load]);

  // Watch topics that are due are looked into every fifteen minutes while the board is open.
  const watchOn = Boolean(d?.watches?.some((w: any) => w.active)) && !d?.settings?.agents_paused;
  useEffect(() => {
    if (!watchOn) return;
    const go = async () => { try { const { data } = await supabase.auth.getSession(); const r = await fetch('/api/watch/run', { method: 'POST', headers: { authorization: 'Bearer ' + (data.session?.access_token || ''), 'content-type': 'application/json' }, body: '{}' }); const j = await r.json(); if (j.ran) load(); } catch { /* next round */ } };
    const first = setTimeout(go, 20000); const t = setInterval(go, 900000); return () => { clearTimeout(first); clearInterval(t); };
  }, [watchOn, load]);

  // Routines that are due are raised every ten minutes while the board is open.
  const routinesOn = Boolean(d?.routines?.some((r: any) => r.active)) && !d?.settings?.agents_paused;
  useEffect(() => {
    if (!routinesOn) return;
    const go = async () => { try { const { data } = await supabase.auth.getSession(); const r = await fetch('/api/routines/run', { method: 'POST', headers: { authorization: 'Bearer ' + (data.session?.access_token || ''), 'content-type': 'application/json' }, body: '{}' }); const j = await r.json(); if (j.raised) load(); } catch { /* next round */ } };
    const first = setTimeout(go, 30000); const t = setInterval(go, 600000); return () => { clearTimeout(first); clearInterval(t); };
  }, [routinesOn, load]);

  // Agents work as soon as something is waiting on them, while the board is open. One pass at a time.
  const running = useRef(false);
  // agentNote used to be a dependency of the effect below while the effect also set it, so finishing a pass
  // re-entered the effect at once. With an item the agents could never advance - a project parent the database
  // would not let them escalate - that was a loop with no exit. The halt flag and the cooldown are refs now, so
  // neither re-renders the board or re-triggers the pass.
  const halted = useRef(false);
  const lastPass = useRef(0);
  const waiting = d && !d.settings?.agents_paused ? d.items.filter((i: any) => (['Ingested', 'Queued', 'Pending Review', 'Needs Revision'].includes(i.status) || (i.status === 'In Progress' && d.actors.some((a: any) => a.name === i.assigned_executor && a.kind === 'agent') && Date.now() - new Date(i.updated_at).getTime() > 200000)) && !(d.settings.paused_entities || []).includes(i.entity) && !(i.status === 'Queued' && d.actors.some((a: any) => a.name === i.assigned_executor && a.kind === 'person'))).length : 0;
  useEffect(() => {
    if (!waiting || running.current || halted.current) return;
    if (Date.now() - lastPass.current < 10000) return;
    running.current = true;
    lastPass.current = Date.now();
    setAgentNote('Agents working on ' + waiting + (waiting === 1 ? ' item…' : ' items…'));
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const res = await fetch('/api/agents/run', { method: 'POST', headers: { authorization: 'Bearer ' + (data.session?.access_token || '') } });
        const j = await res.json();
        if (typeof j.spentToday === 'number') setSpend('$' + j.spentToday.toFixed(2) + ' of $' + Number(j.cap).toFixed(2) + ' today');
        const made = (j.steps || []).length;
        const note = !j.ok || j.message ? 'Agents stopped: ' + (j.message || 'the run failed') : made ? '' : 'Agents stopped: no step could be taken. Open the item to see why.';
        halted.current = note.startsWith('Agents stopped');
        setAgentNote(note);
      } catch { halted.current = true; setAgentNote('Agents stopped: the run could not start.'); }
      running.current = false;
      await load();
    })();
  }, [waiting, load]);

  // Today's schedule is read live from the calendars while the board is open, and again every five minutes.
  const hasCalendar = !!d && d.conns.some((c: any) => c.name === 'google' || c.name === 'microsoft');
  useEffect(() => {
    if (!hasCalendar) return;
    let off = false;
    const go = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const res = await fetch('/api/day', { method: 'POST', headers: { authorization: 'Bearer ' + (data.session?.access_token || '') } });
        const j = await res.json();
        if (!off && j.ok) { setDay(j); if (j.raised) load(); }
      } catch { /* keep the last schedule on screen */ }
    };
    go();
    const t = setInterval(go, 300000);
    return () => { off = true; clearInterval(t); };
  }, [hasCalendar, load]);

  const [toasts, setToasts] = useState<{ id: number; text: string; bad?: boolean }[]>([]);
  const toastSeq = useRef(0);
  const toast = useCallback((text: string, bad?: boolean) => {
    const id = ++toastSeq.current;
    setToasts((t) => [...t.slice(-3), { id, text, bad }]);
    // A failure stays twice as long: it is the one you have to read.
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), bad ? 9000 : 4500);
  }, []);
  // A question with its own buttons, in the page. The browser's confirm can only say OK.
  const [ask, setAsk] = useState<null | { title: string; body: string; label: string; danger?: boolean; run: () => void }>(null);
  useEffect(() => {
    if (!ask) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAsk(null); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [ask]);

  // Every write goes through act, so this is the one place that can say whether it landed.
  const act = async (p: PromiseLike<{ error: any }>, msg?: string) => {
    setErr('');
    const { error } = await p;
    if (error) { setErr(error.message); toast(error.message, true); }
    else toast(msg || 'Saved');
    await load();
  };

  const derived = useMemo(() => {
    if (!d?.tenant) return null;
    const grpOf: Record<string, string> = {};
    d.statuses.forEach((s: any) => { grpOf[s.key] = s.grp; });
    const color: Record<string, string> = {};
    d.entities.forEach((e: any) => { color[e.key] = e.color; });
    const n = (list: Item[], f: (i: Item) => boolean) => list.filter(f).length;
    const inSet = (st: string) => fStatus === 'All' || (GROUPS[fStatus] ? grpOf[st] === fStatus : st === fStatus);
    const inBiz = (e: string) => fBiz === 'All' || (BIZ_OF.get(e) || 'rest') === fBiz;
    const byEP = d.items.filter((i: Item) => (fEntity === 'All' || i.entity === fEntity) && (fPriority === 'All' || i.priority === fPriority) && inBiz(i.entity) && (fAgent === 'All' || i.assigned_executor === fAgent || i.source_agent === fAgent));
    const rows = byEP.filter((i: Item) => inSet(i.status));
    // Things he typed himself that are not finished, wherever they have got to. Not a status and not a
    // business: a different question - what did I ask for, and where is it now.
    // Every agent the board has, not only the ones he wrote. The card in Settings lists custom agents only,
    // which is why the ones carrying the work - Chief-of-Staff, Triage, Reviewer - looked like they did not exist.
    const seen = new Map<string, any>();
    for (const a of [...(d.actors || []), ...(d.customs || [])]) if (!seen.has(a.name)) seen.set(a.name, a);
    const crew = [...seen.values()].filter((a: any) => a.kind === 'agent').map((a: any) => {
      const worked = d.items.filter((i: Item) => i.assigned_executor === a.name);
      const raised = d.items.filter((i: Item) => i.source_agent === a.name);
      const touched = [...worked, ...raised].map((i: Item) => i.updated_at).sort();
      return { ...a, worked: worked.length, raised: raised.length,
        open: worked.filter((i: Item) => grpOf[i.status] !== 'cleared').length,
        last: touched.length ? touched[touched.length - 1] : null };
    }).sort((x: any, y: any) => (y.worked + y.raised) - (x.worked + x.raised) || x.name.localeCompare(y.name));
    const mine = byEP.filter((i: Item) => i.source_agent === 'You' && grpOf[i.status] !== 'cleared');
    const needs = byEP.filter((i: Item) => i.status === 'Escalated to Founder');
    // Items parked on a question of their own, each with the question still open.
    const openQ: Record<string, any> = {};
    (d.questions || []).filter((q: any) => !q.answer).forEach((q: any) => { openQ[q.item_id] = q; });
    const asking = byEP.filter((i: Item) => i.status === 'Waiting on You' && openQ[i.item_id]);
    const itemById: Record<string, Item> = {};
    d.items.forEach((i: Item) => { itemById[i.item_id] = i; });
    return { grpOf, color, n, inSet, rows, needs, asking, openQ, itemById, mine, crew };
  }, [d, fEntity, fStatus, fPriority, fBiz, fAgent]);

  if (err && !d) return <div className='wrap'><p className='err'>{err}</p><button className='btn' onClick={() => supabase.auth.signOut()}>Sign out</button></div>;
  if (!d) return (
    <div className='app'>
      <aside className='side'>
        <div className='side-top'><span className='mark' aria-hidden='true'><LayoutGrid size={17} strokeWidth={2.2} /></span><span className='side-name'>Command</span></div>
        <nav className='side-nav' aria-hidden='true'>
          {[0, 1, 2, 3, 4].map((k) => <span key={k} className='slink'><span className='skel on-dark' style={{ width: '100%', height: 14 }} /></span>)}
        </nav>
      </aside>
      <div className='content'>
        <div className='topbar'><span className='skel' style={{ flex: 1, height: 38, borderRadius: 8 }} /></div>
        <div className='cmain' aria-busy='true'>
          <span className='lab' role='status'>Loading the board…</span>
          {[0, 1, 2].map((k) => (
            <div key={k} className='wcard' style={{ ['--pri' as any]: 'var(--soft)' }} aria-hidden='true'>
              <span className='skel' style={{ width: 110, height: 16 }} />
              <span className='skel' style={{ width: '55%', height: 19 }} />
              <span className='skel' style={{ width: '88%' }} />
              <span className='skel' style={{ width: '36%' }} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
  if (!d.tenant || !derived) {
    return (
      <div className='login box'>
        <h1 style={{ fontSize: 22 }}>No board for this address</h1>
        <p className='muted'>{email} is signed in but is not a member of any board.</p>
        <button className='btn' onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    );
  }
  const { grpOf, color, n, rows, needs, asking, openQ, itemById, mine, crew } = derived;
  const isOwner = d.people.some((p: any) => p.email.toLowerCase() === String(email).toLowerCase() && p.role === 'owner');
  const all: Item[] = d.items;
  const selected: Item | undefined = sel ? itemById[sel] : undefined;
  const staleMs = d.settings.stale_after_minutes * 60000;
  const stale = all.filter((i) => i.status === 'Escalated to Founder' && Date.now() - new Date(i.updated_at).getTime() > staleMs);

  const capture = () => {
    const title = cap.trim();
    if (!title) return;
    setCap('');
    act(supabase.from('work_items').insert({ tenant_id: d.tenant.id, entity: 'Executive', category: 'Captured', title, source_agent: 'You', source_note: 'Typed into the capture box.' }), 'Added to the board');
  };
  const startProject = async () => {
    const title = pj.trim();
    if (title.length < 10) { setPjn('Say a little more about what you want done.'); return; }
    setPj(''); setPjn('Working out the steps…');
    const { error } = await supabase.from('work_items').insert({ tenant_id: d.tenant.id, entity: 'Executive', category: 'Project', tier: 3,
      title: title.slice(0, 200), summary: title, source_agent: 'You', source_note: 'Started as a project from the board.' });
    if (error) { setPjn(error.message); return; }
    setPjn('Started. The board is breaking it into steps; the finished deliverable will arrive in Needs you.');
    load();
  };
  const checkModel = async () => {
    setMc('Checking…');
    try {
      const { data } = await supabase.auth.getSession();
      const res = await fetch('/api/model-check', { method: 'POST', headers: { authorization: 'Bearer ' + (data.session?.access_token || '') } });
      const j = await res.json();
      setMc(j.ok ? 'Connected: ' + (j.model || 'model') + ' answered in ' + j.ms + ' ms.' : 'Not connected: ' + j.message);
    } catch { setMc('Not connected: the check could not run.'); }
  };
  const authed = async (url: string, body?: any) => {
    const { data } = await supabase.auth.getSession();
    const res = await fetch(url, { method: 'POST', headers: { authorization: 'Bearer ' + (data.session?.access_token || ''), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return res.json();
  };
  const connectGoogle = async () => {
    setGNote('Opening Google…');
    try { const j = await authed('/api/google/start'); if (j.ok && j.url) window.location.href = j.url; else setGNote(j.message || 'The connection could not start.'); }
    catch { setGNote('The connection could not start.'); }
  };
  const connectMs = async (which: string) => {
    setMsNote('Opening Microsoft…');
    try {
      const { data } = await supabase.auth.getSession();
      const res = await fetch('/api/ms/start', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (data.session?.access_token || '') }, body: JSON.stringify({ which }) });
      const j = await res.json();
      if (j.ok && j.url) window.location.href = j.url; else setMsNote(j.message || 'The connection could not start.');
    } catch { setMsNote('The connection could not start.'); }
  };
  const update = (id: string, patch: any, msg?: string) => act(supabase.from('work_items').update(patch).eq('item_id', id), msg);

  // Take an item off the list without sending anything. A question parked on you has to come back
  // through Escalated to Founder first, because that is the only move the database allows from there.
  const takeOff = async (i: Item) => {
    if (i.status === 'Waiting on You') {
      const { error } = await supabase.from('work_items').update({ status: 'Escalated to Founder' })
        .eq('item_id', i.item_id).eq('status', 'Waiting on You');
      if (error) { setErr(error.message); return false; }
    }
    const { error } = await supabase.from('work_items').update({ status: 'Completed' }).eq('item_id', i.item_id);
    if (error) { setErr(error.message); return false; }
    return true;
  };
  const removeOne = async (i: Item) => { setErr(''); if (await takeOff(i)) toast('Taken off the list'); await load(); };
  const removeMany = async (list: Item[]) => {
    setErr('');
    let done = 0;
    for (const i of list) { if (!(await takeOff(i))) break; done++; }
    if (done) toast(done === 1 ? 'Taken off the list' : done + ' taken off the list');
    setPicked([]); await load();
  };

  // Answering a question hands the item straight back to the agent that asked, which picks it up on its next run.
  const answer = async (qid: string, text: string) => {
    const t = text.trim();
    if (!t) return;
    setErr('');
    const { data, error } = await supabase.rpc('question_answer', { p_question: qid, p_answer: t });
    if (error) { setErr(error.message); return; }
    if (data && data.ok === false) { setErr(data.why || 'That answer was not accepted.'); return; }
    setAns((pv) => ({ ...pv, [qid]: '' }));
    toast('Answer sent back');
    await load();
  };

  const ql = q.trim().toLowerCase();
  const logRows = d.log.filter((l: any) => {
    const it = l.item_id ? itemById[l.item_id] : null;
    const kind = l.actor_kind === 'person' ? 'You' : l.actor_kind === 'rules' ? 'Rules' : 'Agent';
    if (fActor !== 'All' && kind !== fActor) return false;
    if (fEntity !== 'All' && it?.entity !== fEntity) return false;
    if (!ql) return true;
    return [it?.title, l.actor, l.action, l.note, l.from_status, l.to_status, it?.entity].join(' ').toLowerCase().includes(ql);
  });
  const logChange = (l: any) => l.action === 'status_change' ? l.from_status + ' to ' + l.to_status : l.action.replace('_', ' ');

  const Ent = ({ k }: { k: string }) => <span className='ent'><span className='dot' style={{ background: color[k] || '#475467' }} aria-hidden='true' />{k}</span>;

  const grpCount = (g: string) => n(all, (i: Item) => grpOf[i.status] === g);
  const openGroup = (g: string) => { setFStatus(g); setView(g === 'needs_you' ? 'needs' : 'board'); if (g !== 'needs_you') setMode('table'); };
  const openView = (v: string) => { setView(v); setFStatus('All'); };
  const headCount = view === 'needs' ? needs.length + asking.length : view === 'board' ? rows.length : view === 'mine' ? mine.length : view === 'agents' ? crew.length : 0;
  const filtered = fEntity !== 'All' || fStatus !== 'All' || fPriority !== 'All' || fBiz !== 'All' || fAgent !== 'All';
  const bare = { border: 0, background: 'transparent', font: 'inherit', color: 'inherit', height: 36, padding: 0 } as const;

  return (
    <div className='app'>
      <aside className='side'>
        <div className='side-top'>
          <span className='mark' aria-hidden='true'><LayoutGrid size={17} strokeWidth={2.2} /></span>
          <span className='side-name'>Command</span>
        </div>
        <nav className='side-nav' aria-label='Board'>
          {Object.keys(GROUPS).map((g) => {
            const G = GROUPS[g];
            const c = grpCount(g);
            const on = fStatus === g && (view === 'needs' || view === 'board');
            // The businesses sit under whichever group is open, counted within that group only, and a
            // business with nothing in it is not drawn: an empty row is a row you learn to skip.
            const mine = all.filter((i: Item) => grpOf[i.status] === g);
            const rows = [...BUSINESS.map((b) => ({ key: b.key, label: b.label })), { key: 'rest', label: 'Other' }]
              .map((b) => ({ ...b, n: mine.filter((i: Item) => (BIZ_OF.get(i.entity) || 'rest') === b.key).length }))
              .filter((b) => b.n > 0);
            return (
              <div key={g}>
                <button className={'slink' + (on ? ' on' : '')} aria-current={on ? 'page' : undefined} onClick={() => openGroup(g)}>
                  <G.Icon size={17} strokeWidth={2} aria-hidden='true' />
                  <span className='t'>{G.label}</span>
                  <span className={'scount' + (g === 'needs_you' && c > 0 ? ' hot' : '')}>{c}</span>
                </button>
                {on && rows.length > 1 && (
                  <div className='subs'>
                    <button className={'sublink' + (fBiz === 'All' ? ' on' : '')} onClick={() => setFBiz('All')}>
                      <span className='t'>Everything</span><span className='scount'>{c}</span>
                    </button>
                    {rows.map((b) => (
                      <button key={b.key} className={'sublink' + (fBiz === b.key ? ' on' : '')} onClick={() => setFBiz(b.key)}>
                        <span className='t'>{b.label}</span><span className='scount'>{b.n}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <button className={'slink' + (view === 'agents' ? ' on' : '')} aria-current={view === 'agents' ? 'page' : undefined}
            onClick={() => { setView('agents'); setFStatus('All'); setFBiz('All'); setFAgent('All'); }}>
            <Bot size={17} strokeWidth={2} aria-hidden='true' />
            <span className='t'>Agents</span>
            <span className='scount'>{crew.filter((a: any) => a.active).length}</span>
          </button>
          <button className={'slink' + (view === 'mine' ? ' on' : '')} aria-current={view === 'mine' ? 'page' : undefined}
            onClick={() => { setView('mine'); setFStatus('All'); setFBiz('All'); }}>
            <ListChecks size={17} strokeWidth={2} aria-hidden='true' />
            <span className='t'>My list</span>
            <span className='scount'>{n(all, (i: Item) => i.source_agent === 'You' && grpOf[i.status] !== 'cleared')}</span>
          </button>
          <div className='side-sec'>Views</div>
          {VIEWS.map(([id, label, Icon]) => {
            const on = view === id && fStatus === 'All';
            return (
              <button key={id} className={'slink' + (on ? ' on' : '')} aria-current={on ? 'page' : undefined} onClick={() => openView(id)}>
                <Icon size={17} strokeWidth={2} aria-hidden='true' /><span className='t'>{label}</span>
              </button>
            );
          })}
        </nav>
        <div className='side-foot'>
          <button className={'slink' + (view === 'settings' ? ' on' : '')} aria-current={view === 'settings' ? 'page' : undefined} onClick={() => setView('settings')}>
            <Gear size={17} strokeWidth={2} aria-hidden='true' /><span className='t'>Settings</span>
          </button>
          <div className='who'>
            <span className='avatar' aria-hidden='true'>{initials(String(email))}</span>
            <span style={{ minWidth: 0, flex: 1 }}><b title={String(email)}>{String(email).split('@')[0]}</b><small>{isOwner ? 'Owner' : 'Staff'}</small></span>
            <button className='btn' style={{ minHeight: 30, padding: '0 9px', fontSize: 12, background: 'transparent', color: '#C7D4E8', borderColor: 'rgba(255,255,255,.2)' }} onClick={() => supabase.auth.signOut()}>Sign out</button>
          </div>
        </div>
      </aside>

      <div className='content'>
        <div className='topbar'>
          <Plus size={18} strokeWidth={2} aria-hidden='true' style={{ color: 'var(--mute)', flex: 'none' }} />
          <input id='cap' className='fld' aria-label='Capture a thought or task, any time' placeholder='Capture a thought or task, any time…'
            style={{ flex: 1, minWidth: 0, border: 0, height: 38, boxShadow: 'none' }} value={cap}
            onChange={(e) => setCap(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') capture(); }} />
          <button className='btn go' style={{ minHeight: 38 }} onClick={capture}>Add</button>
          {d.settings.agents_paused && <span className='tag' style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}>All agents paused</span>}
        </div>

        <div className='cmain'>
          {err && <p className='err' role='alert'>{err}</p>}
          {agentNote && <p className='muted' role='status' style={{ fontSize: 14 }}>{agentNote}{agentNote.startsWith('Agents stopped') && <> <button className='btn' style={{ fontSize: 13, padding: '0 10px', minHeight: 30 }} onClick={() => { halted.current = false; lastPass.current = 0; setAgentNote(''); }}>Try again</button></>}</p>}

          <div className='pagehead'>
            <h1>{TITLES[view]}{fBiz !== 'All' && <span style={{ color: 'var(--mute)', fontWeight: 600 }}>· {(BUSINESS.find((b) => b.key === fBiz) || { label: 'Other' }).label}</span>}{fAgent !== 'All' && <span style={{ color: 'var(--mute)', fontWeight: 600 }}>· {fAgent}</span>}{headCount > 0 && <span className='hcount'>{headCount}</span>}</h1>
            <div className='row' style={{ gap: 8, alignItems: 'center' }}>
              <span className='msel' style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <SlidersHorizontal size={15} strokeWidth={2} aria-hidden='true' style={{ color: 'var(--mute)' }} />
                <select aria-label='Priority' value={fPriority} style={bare} onChange={(e) => setFPriority(e.target.value)}>
                  <option value='All'>All priorities</option>
                  {PRIORITIES.map((pr) => <option key={pr}>{pr}</option>)}
                </select>
              </span>
              {view === 'board' && (
                <span className='msel' style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <select aria-label='Status' value={fStatus} style={bare} onChange={(e) => setFStatus(e.target.value)}>
                    <option value='All'>All statuses</option>
                    {Object.keys(GROUPS).map((g) => <option key={g} value={g}>{GROUPS[g].label} (group)</option>)}
                    {d.statuses.map((st: any) => <option key={st.key} value={st.key}>{st.key}</option>)}
                  </select>
                </span>
              )}
              {filtered && <button className='btn' style={{ minHeight: 38 }} onClick={() => { setFEntity('All'); setFStatus('All'); setFPriority('All'); setFBiz('All'); setFAgent('All'); }}>Clear</button>}
            </div>
          </div>

      <div className='main'>
        <div className='left'>
          {view === 'day' && (
            <>
              <p className='muted' style={{ fontSize: 14 }}>Kept current as things arrive, not once a day.</p>
              <div className='row' style={{ gap: 14 }}>
                {[[`Today's schedule`, ['Outlook calendar', 'Google Calendar']], ['Priority inbox', ['Outlook mail']]].map(([title, names]: any) => (
                  <div key={title} className='box card' style={{ flex: '1 1 300px' }}>
                    <h2 style={{ fontSize: 15 }}>{title}</h2>
                    {d.feeds.filter((f: any) => names.includes(f.name)).map((f: any) => (
                      <div key={f.name} className='row' style={{ justifyContent: 'space-between', fontSize: 14 }}>
                        <span>{f.name}</span>
                        <span className='tag'>{f.status === 'live' ? 'Live · synced ' + (f.last_synced_at ? age(f.last_synced_at) + ' ago' : 'never') : 'Not connected yet'}</span>
                      </div>
                    ))}
                    {title === `Today's schedule` && day && (() => {
                      const clash = new Set<number>((day.conflicts || []).flat());
                      const at = (s: string) => new Date(s).toLocaleTimeString('en-US', { timeZone: day.timeZone, hour: 'numeric', minute: '2-digit' });
                      return (
                        <div className='col' style={{ gap: 6, marginTop: 4 }}>
                          {Object.entries(day.feeds || {}).filter(([, f]: any) => f.error).map(([name, f]: any) => <span key={name} className='err' style={{ fontSize: 13 }}>{name}: {f.error}</span>)}
                          {day.events.length === 0 && <span className='muted' style={{ fontSize: 14 }}>Nothing on the calendar today.</span>}
                          {clash.size > 0 && <span style={{ fontSize: 13, fontWeight: 600, color: '#B42318' }}>{day.conflicts.length} {day.conflicts.length === 1 ? 'conflict' : 'conflicts'} today</span>}
                          {day.events.map((e: any, i: number) => (
                            <div key={i} className='row' style={{ gap: 10, fontSize: 14, flexWrap: 'nowrap', alignItems: 'baseline' }}>
                              <span style={{ flex: '0 0 118px', color: clash.has(i) ? '#B42318' : undefined, fontWeight: clash.has(i) ? 600 : 400 }}>{e.allDay ? 'All day' : at(e.start) + ' – ' + at(e.end)}</span>
                              <span style={{ minWidth: 0 }}>{e.title}{e.location ? <span className='muted'> · {e.location}</span> : null}{clash.has(i) ? <span style={{ color: '#B42318' }}> · overlaps</span> : null}</span>
                            </div>
                          ))}
                        </div>);
                    })()}
                  </div>
                ))}
              </div>
              <h2 style={{ fontSize: 15, marginTop: 6 }}>Status across entities</h2>
              <div className='scroll'><table className='t' style={{ minWidth: 520 }}>
                <thead><tr><th scope='col'>Entity</th>{Object.keys(GROUPS).map((g) => <th key={g} scope='col'>{GROUPS[g].label}</th>)}</tr></thead>
                <tbody>{d.entities.map((e: any) => (
                  <tr key={e.key}><td><Ent k={e.key} /></td>
                    {Object.keys(GROUPS).map((g) => <td key={g}>{n(all, (i) => i.entity === e.key && grpOf[i.status] === g)}</td>)}</tr>
                ))}</tbody>
              </table></div>
              <h2 style={{ fontSize: 15, marginTop: 6 }}>Waiting for your sign-off</h2>
              {n(all, (i) => i.status === 'Escalated to Founder') === 0 && <div className='empty'>Nothing is waiting on you.</div>}
              {all.filter((i) => i.status === 'Escalated to Founder').sort((a, b) => new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime()).map((i) => {
                const mins = (Date.now() - new Date(i.updated_at).getTime()) / 60000;
                const aged = mins > d.settings.stale_after_minutes ? 'stale' : mins > d.settings.top_after_minutes ? 'waiting too long' : mins > d.settings.resend_after_minutes ? 'getting old' : '';
                return (
                <div key={i.item_id} className='box row' style={{ padding: '12px 16px', justifyContent: 'space-between', alignItems: 'center', borderColor: aged === 'stale' || aged === 'waiting too long' ? '#B42318' : undefined }}>
                  <div className='col' style={{ gap: 2 }}><b style={{ fontSize: 14 }}>{i.title}</b>
                    <span className='muted'>{i.entity} · {i.priority} · waiting {age(i.updated_at)}{aged ? <b style={{ color: '#B42318' }}> · {aged}</b> : null}</span></div>
                  <button className='btn' onClick={() => setSel(i.item_id)}>Open</button>
                </div>);
              })}
            </>
          )}

          {view === 'needs' && (
            <>
              {needs.length === 0 && asking.length === 0 && <div className='empty'>Nothing is waiting on you for these filters.</div>}

              {/* An agent stopped because it needs one thing only you have. Answering sends it straight back to work. */}
              {asking.map((i: Item) => {
                const q = openQ[i.item_id];
                const typed = ans[q.id] ?? '';
                return (
                  <div key={i.item_id} className='wcard' style={{ ['--pri' as any]: 'var(--orange)' }}>
                    <div className='chips'>
                      <span className='chip' style={{ background: tint(color[i.entity], .14), border: '1px solid ' + tint(color[i.entity], .35), color: 'var(--ink)' }}>{i.entity}</span>
                      <span className='chip ask'>Needs input</span>
                      <span className='stamp'>Asked {age(q.asked_at)}</span>
                    </div>
                    <div className='wtitle'>{i.title}</div>
                    <div className='wsum'><b style={{ color: 'var(--ink)' }}>{q.asked_by}</b> cannot finish without this: {q.question}</div>
                    {Array.isArray(q.options) && q.options.length > 0 && (
                      <div className='row' style={{ gap: 8 }}>
                        {q.options.map((o: string, k: number) => (
                          <button key={k} className='btn go' style={{ fontSize: 14 }} onClick={() => answer(q.id, o)}>{o}</button>
                        ))}
                      </div>
                    )}
                    <textarea className='fld' rows={2} placeholder='Or answer in your own words' value={typed}
                      onChange={(e) => setAns((pv) => ({ ...pv, [q.id]: e.target.value }))}
                      onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) answer(q.id, typed); }} />
                    <div className='row' style={{ gap: 8 }}>
                      <button className='btn go' disabled={!typed.trim()} onClick={() => answer(q.id, typed)}>Answer &amp; send back</button>
                      <button className='btn' onClick={() => setSel(i.item_id)}>Open item</button>
                      <button className='btn' onClick={() => removeOne(i)}>Remove</button>
                    </div>
                  </div>
                );
              })}

              {needs.map((i: Item) => {
                const fails = d.fails[i.item_id];
                return (
                  <div key={i.item_id} className='wcard' style={{ ['--pri' as any]: PRI_COLOR[i.priority] || 'var(--line)' }}>
                    <div className='chips'>
                      <span className='chip' style={{ background: tint(color[i.entity], .14), border: '1px solid ' + tint(color[i.entity], .35), color: 'var(--ink)' }}>{i.entity}</span>
                      <span className={'chip pri' + (i.priority === 'Critical' ? ' crit' : i.priority === 'High' ? ' hot' : '')}>{i.priority}</span>
                      <span className='stamp'>{age(i.updated_at)}</span>
                    </div>
                    <div className='wtitle'>{i.title}</div>
                    {i.summary && <div className='wsum'>{i.summary.length > 240 ? i.summary.slice(0, 240).trimEnd() + '…' : i.summary}</div>}
                    <div className='flow'>
                      <User size={13} strokeWidth={2} aria-hidden='true' /><b>{i.source_agent}</b>
                      <span aria-hidden='true'>›</span><b>{i.assigned_executor}</b>
                      <span aria-hidden='true'>›</span><CheckCircle2 size={13} strokeWidth={2} aria-hidden='true' /><b>{i.reviewer_agent}</b>
                    </div>
                    <div className='row' style={{ gap: 8, marginTop: 2 }}>
                      {fails
                        ? <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--danger)', alignSelf: 'center' }}>{fails} rule {fails === 1 ? 'check needs' : 'checks need'} you. Open it to decide.</span>
                        : <>
                          <label className='row' style={{ gap: 6, alignItems: 'center', fontSize: 13, color: 'var(--mute)' }}><input type='checkbox' checked={picked.includes(i.item_id)} onChange={(e) => setPicked(e.target.checked ? [...picked, i.item_id] : picked.filter((x) => x !== i.item_id))} />Select</label>
                          <button className='btn go' onClick={() => update(i.item_id, { status: i.external ? 'Approved' : 'Completed' }, i.external ? 'Wording approved' : 'Marked done')}>{i.external ? 'Approve the wording' : 'Mark done'}</button>
                        </>}
                      <button className='btn' onClick={() => setSel(i.item_id)}>Open, edit or send back</button>
                      <button className='btn' onClick={() => removeOne(i)}>Remove</button>
                    </div>
                  </div>
                );
              })}

              {/* Remove all covers the questions too, so this number is the number in the heading. */}
              {(needs.length > 0 || asking.length > 0) && (() => {
                const everything = [...needs, ...asking];
                const clean = needs.filter((i: Item) => !d.fails[i.item_id]);
                const chosen = clean.filter((i: Item) => picked.includes(i.item_id));
                return (
                  <div className='actionbar'>
                    {clean.length >= 2 && <>
                      <button className='btn' onClick={() => setPicked(chosen.length === clean.length ? [] : clean.map((i: Item) => i.item_id))}>{chosen.length === clean.length ? 'Clear selection' : 'Select all with no open checks'}</button>
                      <button className='btn go' disabled={!chosen.length} onClick={async () => {
                        setErr('');
                        let done = 0;
                        for (const i of chosen) { const { error } = await supabase.from('work_items').update({ status: i.external ? 'Approved' : 'Completed' }).eq('item_id', i.item_id).eq('status', 'Escalated to Founder'); if (error) { setErr(error.message); toast(error.message, true); break; } done++; }
                        if (done) toast(done === 1 ? 'One cleared' : done + ' cleared');
                        setPicked([]); await load();
                      }}>Approve wording / mark done ({chosen.length})</button>
                      <button className='btn' disabled={!chosen.length} onClick={() => removeMany(chosen)}>Remove selected ({chosen.length})</button>
                    </>}
                    <button className='btn' style={{ marginLeft: 'auto', color: 'var(--danger)', borderColor: 'var(--danger)' }}
                      onClick={() => setAsk({
                        title: 'Take all ' + everything.length + ' off the list?',
                        body: 'Nothing is sent and nothing is deleted. They move to Completed and stay searchable under Status.',
                        label: 'Take them off', danger: true, run: () => removeMany(everything),
                      })}>
                      Remove all {everything.length}</button>
                  </div>);
              })()}
            </>
          )}

          {view === 'agents' && (
            <>
              <p className='muted' style={{ fontSize: 14 }}>
                {crew.filter((a: any) => a.active).length} on, {crew.filter((a: any) => !a.active).length} off.
                An agent with no work has either nothing pointed at it or nothing to do; a brief alone does not give it either.
              </p>
              <div className='scroll'>
                <table className='t'>
                  <thead><tr><th>Agent</th><th>Business</th><th>Engine</th><th>Open</th><th>Worked</th><th>Raised</th><th>Last active</th><th /></tr></thead>
                  <tbody>
                    {crew.map((a: any) => (
                      <tr key={a.name} style={a.active ? undefined : { opacity: .55 }}>
                        <td style={{ fontWeight: 600 }}>{a.name}{!a.active && <span className='tag' style={{ marginLeft: 8 }}>off</span>}</td>
                        <td>{a.home_entity || 'any'}</td>
                        <td className='muted'>{a.engine === 'grok' ? 'Grok, live search' : a.engine === 'grok-light' ? 'Grok light' : 'Azure'}</td>
                        <td>{a.open || ''}</td>
                        <td>{a.worked || ''}</td>
                        <td>{a.raised || ''}</td>
                        <td className='muted'>{a.last ? age(a.last) + ' ago' : 'never'}</td>
                        <td>
                          <div className='row' style={{ gap: 6, justifyContent: 'flex-end' }}>
                            {(a.worked > 0 || a.raised > 0) && (
                              <button className='btn' style={{ fontSize: 13, minHeight: 32, padding: '0 10px' }}
                                onClick={() => { setFAgent(a.name); setView('board'); setFStatus('All'); }}>Its work</button>
                            )}
                            {isOwner && a.role === 'custom' && (
                              <button className={'btn ' + (a.active ? '' : 'go')} style={{ fontSize: 13, minHeight: 32, padding: '0 10px' }}
                                onClick={() => act(supabase.from('actors').update({ active: !a.active }).eq('id', a.id), a.active ? a.name + ' switched off' : a.name + ' switched on')}>
                                {a.active ? 'Switch off' : 'Switch on'}</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {view === 'mine' && (
            <>
              {mine.length === 0
                ? <div className='empty'>Nothing of yours is open — anything you type in the capture bar appears here until it is done.</div>
                : mine.map((i: Item) => (
                  <div key={i.item_id} className='wcard' style={{ ['--pri' as any]: PRI_COLOR[i.priority] || 'var(--line)' }}>
                    <div className='chips'>
                      <span className='chip' style={{ background: tint(color[i.entity], .14), border: '1px solid ' + tint(color[i.entity], .35), color: 'var(--ink)' }}>{i.entity}</span>
                      <span className='chip pri'>{i.status}</span>
                      <span className='stamp'>asked {age(i.created_at)} ago</span>
                    </div>
                    <div className='wtitle'>{i.title}</div>
                    {i.summary && <div className='wsum'>{i.summary.length > 200 ? i.summary.slice(0, 200).trimEnd() + '…' : i.summary}</div>}
                    <div className='row' style={{ gap: 8, marginTop: 2 }}>
                      <button className='btn' onClick={() => setSel(i.item_id)}>Open</button>
                      <button className='btn' onClick={() => removeOne(i)}>Remove</button>
                    </div>
                  </div>
                ))}
            </>
          )}

          {view === 'board' && (
            <>
              <div className='row' style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <span className='muted' style={{ fontSize: 14 }}>{rows.length} {rows.length === 1 ? 'item matches' : 'items match'} the filters</span>
                <div className='row' style={{ gap: 8 }}>
                  <button className={'btn line' + (mode === 'pipeline' ? ' on' : '')} onClick={() => setMode('pipeline')}>Pipeline</button>
                  <button className={'btn line' + (mode === 'table' ? ' on' : '')} onClick={() => setMode('table')}>Table</button>
                </div>
              </div>
              {mode === 'pipeline' ? (
                <div className='cols'>
                  {d.statuses.filter((s: any) => derived.inSet(s.key)).map((s: any) => {
                    const list = rows.filter((i: Item) => i.status === s.key);
                    return (
                      <div key={s.key} className='colm'>
                        <div className='row' style={{ justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                          <span className='pill' style={{ background: STATUS_COLOR[s.key] }}>{s.key}</span><span className='muted'>{list.length}</span>
                        </div>
                        {list.length === 0 && <span className='muted' style={{ padding: '6px 2px' }}>None</span>}
                        {list.map((i: Item) => (
                          <button key={i.item_id} className='mini' onClick={() => setSel(i.item_id)}>
                            <strong>{i.title}</strong><span>{i.entity} · {i.priority}</span><span>With {i.assigned_executor}</span>
                          </button>
                        ))}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className='scroll'><table className='t'>
                  <thead><tr><th scope='col'>Item</th><th scope='col'>Entity</th><th scope='col'>Status</th><th scope='col'>Executor</th><th scope='col'>Priority</th><th scope='col'>Age</th><th scope='col'><span className='lab'>Open</span></th></tr></thead>
                  <tbody>{rows.map((i: Item) => (
                    <tr key={i.item_id}><td style={{ fontWeight: 500 }}>{i.title}</td><td><Ent k={i.entity} /></td>
                      <td><span className='pill' style={{ background: STATUS_COLOR[i.status] }}>{i.status}</span></td>
                      <td>{i.assigned_executor}</td><td>{i.priority}</td><td>{age(i.updated_at)}</td>
                      <td><button className='btn' style={{ padding: '0 12px', fontSize: 13 }} onClick={() => setSel(i.item_id)}>Open</button></td></tr>
                  ))}</tbody>
                </table></div>
              )}
            </>
          )}

          {view === 'log' && (
            <>
              <div className='row' style={{ gap: 10, alignItems: 'flex-end' }}>
                <div className='col' style={{ flex: '1 1 260px' }}><label className='lab' htmlFor='q'>Search the log</label>
                  <input id='q' className='fld' value={q} onChange={(e) => setQ(e.target.value)} placeholder='Item, person, agent or note' /></div>
                <div className='col'><label className='lab' htmlFor='fa'>Who</label>
                  <select id='fa' className='fld' value={fActor} onChange={(e) => setFActor(e.target.value)}>
                    <option value='All'>Everyone</option><option value='Agent'>Agents</option><option value='Rules'>Rules engine</option><option value='You'>People</option>
                  </select></div>
                <span className='muted' style={{ paddingBottom: 12 }}>{logRows.length} {logRows.length === 1 ? 'entry' : 'entries'}. Entries can never be edited or deleted.</span>
              </div>
              <div className='scroll'><table className='t'>
                <thead><tr><th scope='col'>When</th><th scope='col'>Who</th><th scope='col'>Item</th><th scope='col'>Entity</th><th scope='col'>Change</th><th scope='col'>Note</th></tr></thead>
                <tbody>{logRows.map((l: any) => { const it = l.item_id ? itemById[l.item_id] : null; return (
                  <tr key={l.id}><td>{when(l.created_at)}</td><td>{l.actor}</td><td style={{ fontWeight: 500 }}>{it?.title || ''}</td><td>{it?.entity || ''}</td><td>{logChange(l)}</td><td>{l.action === 'captured' || l.action === 'ingested' ? '' : l.note || ''}</td></tr>
                ); })}</tbody>
              </table></div>
            </>
          )}

          {view === 'settings' && (
            <>
              <div className='box card'>
                <h2 style={{ fontSize: 15 }}>Kill switch</h2>
                <p className='muted' style={{ fontSize: 14 }}>Pauses every agent at once. The database refuses agent writes while it is on.</p>
                <div><button disabled={!isOwner} title={isOwner ? undefined : 'Only the owner can use the kill switch'} className={'btn ' + (d.settings.agents_paused ? 'go' : 'warn')}
                  onClick={() => act(supabase.from('tenant_settings').update({ agents_paused: !d.settings.agents_paused, updated_at: new Date().toISOString() }).eq('tenant_id', d.tenant.id), d.settings.agents_paused ? 'Agents resumed' : 'All agents paused')}>
                  {d.settings.agents_paused ? 'Resume all agents' : 'Pause all agents'}</button></div>
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>Feeds</h2>
                {d.feeds.map((f: any) => <div key={f.name} className='row' style={{ justifyContent: 'space-between', fontSize: 14 }}><span>{f.name}</span><span className='tag'>{f.status === 'live' ? 'Live' : 'Not connected yet'}</span></div>)}
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>Rule checks</h2>
                {d.rules.map((r: any) => <div key={r.id} className='row' style={{ justifyContent: 'space-between', fontSize: 14, gap: 8 }}><span><b>{r.entity}:</b> {r.description}</span><span className='tag'>{r.severity === 'block' ? 'Blocks' : 'Flags'}</span></div>)}
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>Standing approvals</h2>
                <p className='muted' style={{ fontSize: 14 }}>A tier 2 draft clears without you only when it matches one of these templates word for word, apart from the {'{placeholders}'}. Each placeholder takes one short value such as a name, date or time.</p>
                <p className='muted' style={{ fontSize: 14 }}>A template on trial sends nothing. The board counts how many of its drafts you approved without changing a word, and tells you when it looks ready. Turning it on is always your decision, and one edit restarts the count.</p>
                {d.standing.length === 0 && <span className='muted' style={{ fontSize: 14 }}>None yet. Every outside message waits for you.</span>}
                {d.standing.map((x: any) => (
                  <div key={x.id} className='box col' style={{ padding: 12, gap: 6 }}>
                    <div className='row' style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                      <b style={{ fontSize: 14 }}>{x.entity} · {x.category} · to {x.recipient_class}{x.approved_at ? '' : ' · on trial'}</b>
                      {isOwner && <button className='btn warn' style={{ fontSize: 13 }} onClick={() => act(supabase.from('standing_approvals').update({ revoked_at: new Date().toISOString() }).eq('id', x.id), 'Template revoked')}>Revoke</button>}
                    </div>
                    <span style={{ fontSize: 13, whiteSpace: 'pre-wrap', color: '#344054' }}>{x.template}</span>
                    {x.approved_at
                      ? <span className='muted' style={{ fontSize: 12 }}>Sending on its own since {new Date(x.approved_at).toLocaleDateString()}{x.approved_by ? ', approved by ' + x.approved_by : ''}.</span>
                      : (() => {
                          const t = d.trials.find((y: any) => y.approval_id === x.id);
                          const need = Number(d.settings.trial_threshold || 20);
                          const streak = Number(t?.clean_streak || 0);
                          const ready = streak >= need;
                          return <div className='col' style={{ gap: 6 }}>
                            <span className='muted' style={{ fontSize: 12 }}>{t?.approvals ? streak + ' approved unchanged in a row (' + need + ' needed) · ' + t.approvals + ' used in total · ' + t.edits + ' edited by you · best run ' + t.best_streak : 'No drafts have used this template yet.'}</span>
                            {ready && <span style={{ fontSize: 13, color: '#067647' }}><b>This looks ready.</b> Turning it on lets a matching draft send without you.</span>}
                            {isOwner && <div><button className='btn go' style={{ fontSize: 13 }} onClick={() => setAsk({
                              title: 'Let this template send on its own?',
                              body: 'Matching drafts will send without you from now on.' + (ready ? '' : streak ? ' ' + streak + ' of ' + need + ' clean approvals so far.' : ' No draft has used this template yet.'),
                              label: 'Turn it on',
                              run: () => act(supabase.from('standing_approvals').update({ approved_at: new Date().toISOString(), approved_by: email }).eq('id', x.id), 'Template turned on'),
                            })}>Let this send on its own</button></div>}
                          </div>;
                        })()}
                  </div>
                ))}
                {d.promo.map((c: any) => (
                  <div key={c.entity + c.category} className='box row' style={{ padding: 12, justifyContent: 'space-between', alignItems: 'center', borderColor: '#175CD3' }}>
                    <span style={{ fontSize: 14 }}>You have approved <b>{c.approvals}</b> “{c.category}” messages for {c.entity} without editing them. A template would let these clear without you.</span>
                    <button className='btn' onClick={() => setSa({ entity: c.entity, category: c.category, recipient_class: '', template: itemById[c.last_item]?.draft_output || '' })}>Start a template from the last one</button>
                  </div>
                ))}
                {isOwner && <>
                <div className='row' style={{ gap: 8 }}>
                  <div className='col'><label className='lab' htmlFor='sae'>Entity</label>
                    <select id='sae' className='fld' value={sa.entity} onChange={(e) => setSa({ ...sa, entity: e.target.value })}><option value=''>Choose…</option>{d.entities.map((e: any) => <option key={e.key} value={e.key}>{e.label}</option>)}</select></div>
                  <div className='col'><label className='lab' htmlFor='sac'>Category</label><input id='sac' className='fld' value={sa.category} onChange={(e) => setSa({ ...sa, category: e.target.value })} placeholder='Appointment confirmation' /></div>
                  <div className='col'><label className='lab' htmlFor='sar'>Sent to</label><input id='sar' className='fld' value={sa.recipient_class} onChange={(e) => setSa({ ...sa, recipient_class: e.target.value })} placeholder='Existing clients' /></div>
                </div>
                <div className='col'><label className='lab' htmlFor='sat'>Template</label>
                  <textarea id='sat' className='fld' rows={4} value={sa.template} onChange={(e) => setSa({ ...sa, template: e.target.value })} placeholder={'Hello {name},\n\nThis confirms your appointment on {date} at {time}.'} /></div>
                <div><button className='btn' disabled={!sa.entity || !sa.category.trim() || !sa.recipient_class.trim() || !sa.template.trim()}
                  onClick={async () => { await act(supabase.from('standing_approvals').insert({ tenant_id: d.tenant.id, entity: sa.entity, category: sa.category.trim(), recipient_class: sa.recipient_class.trim(), template: sa.template, approved_by: email, approved_at: new Date().toISOString() })); setSa({ entity: '', category: '', recipient_class: '', template: '' }); }}>Approve this template</button></div>
                </>}
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>People</h2>
                <p className='muted' style={{ fontSize: 14 }}>A delegate can approve what you can. Staff can see the board, capture, edit and send back, but cannot approve a tier 3 item, lower a tier or change settings.</p>
                {d.people.map((p: any) => (
                  <div key={p.email} className='row' style={{ justifyContent: 'space-between', alignItems: 'center', fontSize: 14 }}>
                    <span>{p.email}</span>
                    <span className='row' style={{ gap: 8, alignItems: 'center' }}><span className='tag'>{p.role === 'owner' ? 'Owner' : p.role === 'delegate' ? 'Delegate' : 'Staff'}</span>
                      {isOwner && p.role !== 'owner' && <button className='btn warn' style={{ fontSize: 13 }} onClick={() => act(supabase.rpc('member_remove', { p_email: p.email }))}>Remove</button>}</span>
                  </div>
                ))}
                {isOwner && (
                  <div className='row' style={{ gap: 8, alignItems: 'flex-end' }}>
                    <div className='col' style={{ flex: '1 1 220px' }}><label className='lab' htmlFor='npe'>Email they sign in with</label><input id='npe' className='fld' type='email' value={np.email} onChange={(e) => setNp({ ...np, email: e.target.value })} /></div>
                    <div className='col'><label className='lab' htmlFor='npr'>Role</label><select id='npr' className='fld' value={np.role} onChange={(e) => setNp({ ...np, role: e.target.value })}><option value='delegate'>Delegate</option><option value='staff'>Staff</option></select></div>
                    <button className='btn' disabled={!/^\S+@\S+\.\S+$/.test(np.email.trim())} onClick={async () => { await act(supabase.rpc('member_add', { p_email: np.email.trim(), p_role: np.role })); setNp({ email: '', role: 'delegate' }); }}>Add</button>
                  </div>
                )}
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>Google Calendar connection</h2>
                <p className='muted' style={{ fontSize: 14 }}>Read-only, main calendar. Events are shown on Executive Day and are not stored.</p>
                {(() => { const c = d.conns.find((x: any) => x.name === 'google'); return (
                  <div className='row' style={{ gap: 10 }}>
                    <span style={{ fontSize: 14 }}>{c ? 'Connected as ' + c.account : 'Not connected yet'}</span>
                    <button className='btn' onClick={connectGoogle}>{c ? 'Reconnect' : 'Connect Google Calendar'}</button>
                    {gNote && <span style={{ fontSize: 14 }} role='status'>{gNote}</span>}
                  </div>); })()}
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>Microsoft connections</h2>
                <p className='muted' style={{ fontSize: 14 }}>Each mailbox account is connected on its own. Mail can be read, drafted and sent; calendar and files are read only. Sending has its own switch below.</p>
                {[['microsoft', 'Agency', 'francis@weahagency.com'], ['microsoft-zion', 'Zion Voc Rehab', 'a zionvocrehab.com account']].map(([key, label, who]) => { const c = d.conns.find((x: any) => x.name === key); return (
                  <div key={key} className='row' style={{ gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 14 }}><b>{label}:</b> {c ? 'connected as ' + c.account : 'not connected yet. Sign in as ' + who + '.'}</span>
                    {isOwner && <button className='btn' onClick={() => connectMs(key)}>{c ? 'Reconnect' : 'Connect'}</button>}
                  </div>); })}
                {msNote && <span style={{ fontSize: 14 }} role='status'>{msNote}</span>}
                <div><button className='btn' disabled={boxes === 'busy'} onClick={async () => { setBoxes('busy'); try { setBoxes(await authed('/api/mail-status')); } catch { setBoxes({ ok: false, message: 'The check could not run.' }); } }}>Check which mailboxes can be reached</button></div>
                {boxes && boxes !== 'busy' && (boxes.ok
                  ? boxes.boxes.map((b: any) => <span key={b.connection + b.address} style={{ fontSize: 14, color: b.ok ? undefined : '#B42318' }} role='status'>{b.address}: {b.ok ? 'reachable, ' + b.unread + ' unread of ' + b.total + ' in the inbox' : b.note}</span>)
                  : <span className='err' style={{ fontSize: 14 }}>{boxes.message}</span>)}
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>Mail reader</h2>
                <p className='muted' style={{ fontSize: 14 }}>When on, unread mail in the Focused inbox becomes an item on the board: sender, subject line and a pointer to the message. The AI reads the message itself only while it works on the item, and the message is never copied into the board. Nothing in a mailbox is changed. Newsletters and no-reply senders are skipped.</p>
                {[['agency', 'Agency mailboxes', 'francis@weahagency.com and contact@axfpro.com'], ['zion', 'Zion Voc Rehab mailboxes', 'service@, office@ and billing@. Your data-handling policy version 2 does not allow this yet: adopt version 3 first']].map(([k, label, note]) => { const on = (d.settings.mail_reader || []).includes(k); return (
                  <div key={k} className='row' style={{ gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 14 }}><b>{label}:</b> {on ? 'on' : 'off'}. {note}.</span>
                    <button className={'btn ' + (on ? 'warn' : 'go')} disabled={!isOwner} title={isOwner ? undefined : 'Only the owner can change this'}
                      onClick={() => act(supabase.from('tenant_settings').update({ mail_reader: on ? (d.settings.mail_reader || []).filter((g: string) => g !== k) : [...(d.settings.mail_reader || []), k], updated_at: new Date().toISOString() }).eq('tenant_id', d.tenant.id))}>{on ? 'Turn off' : 'Turn on'}</button>
                  </div>); })}
                <div className='row' style={{ gap: 10, alignItems: 'center' }}><button className='btn' disabled={!(d.settings.mail_reader || []).length || mr === 'busy'} onClick={async () => { setMr('busy'); try { const j = await authed('/api/mail/sync'); setMr(j.message || ''); load(); } catch { setMr('The check could not run.'); } }}>Check mail now</button>{mr && mr !== 'busy' && <span style={{ fontSize: 14 }} role='status'>{mr}</span>}</div>
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>Sending</h2>
                <p className='muted' style={{ fontSize: 14 }}>Off until you turn it on. When on, an approved outside item gets a Send box where you type the recipient; the board never picks one. The rule checks run again on the final words, each item is sent once, and Zion mail leaves only from a zionvocrehab.com mailbox. The kill switch stops sending too.</p>
                <div className='row' style={{ gap: 10, alignItems: 'center' }}>
                  <button disabled={!isOwner} title={isOwner ? undefined : 'Only the owner can change this'} className={'btn ' + (d.settings.sending_enabled ? 'warn' : 'go')}
                    onClick={() => act(supabase.from('tenant_settings').update({ sending_enabled: !d.settings.sending_enabled, updated_at: new Date().toISOString() }).eq('tenant_id', d.tenant.id))}>
                    {d.settings.sending_enabled ? 'Turn sending off' : 'Turn sending on'}</button>
                  <span className='tag'>{d.settings.sending_enabled ? 'On' : 'Off'}</span>
                </div>
                {Array.from(new Set(Object.keys(SENDERS).flatMap((e) => sendAddresses(e, d.conns)))).map((a) => { const done = (d.settings.sending_tested || []).includes(a); const who = Object.keys(SENDERS).filter((e) => sendAddresses(e, d.conns).includes(a)).join(', '); return (
                  <div key={a} className='row' style={{ gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 14 }}><b>{a}</b> ({who}): {done ? 'test passed, ready to send' : 'needs one test before it can send'}</span>
                    {isOwner && <button className='btn' disabled={!d.settings.sending_enabled || sn === 'busy'} onClick={async () => { setSn('busy'); try { const j = await authed('/api/send', { test: a }); setSn(j.message || ''); load(); } catch { setSn('The test could not run.'); } }}>Send a test to me</button>}
                  </div>); })}
                {sn && sn !== 'busy' && <span style={{ fontSize: 14 }} role='status'>{sn}</span>}
                {d.sent.length > 0 && <div className='col' style={{ gap: 4 }}><span className='lab'>Sent from the board</span>
                  {d.sent.map((s: any) => <span key={s.id} style={{ fontSize: 13, color: s.status === 'sent' ? undefined : '#B42318' }}>{new Date(s.created_at).toLocaleString()} · {s.status === 'sent' ? 'Sent' : s.status === 'failed' ? 'Failed' : 'Unfinished: check the Sent folder'} · {s.kind === 'test' ? 'Test' : s.subject} · {s.from_addr} to {s.to_addr}{s.cc_addr ? ', copy ' + s.cc_addr : ''}{s.crm_note ? ' · CRM: ' + s.crm_note : ''}{s.status === 'failed' && s.detail ? ' · ' + s.detail : ''}</span>)}
                </div>}
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>Warrants check</h2>
                <p className='muted' style={{ fontSize: 14 }}>Type one or more authorization numbers to see whether the warrant index or the Zion CRM already shows a payment. This is the same check the agents run before a USOR payment follow-up.</p>
                <div className='row' style={{ gap: 8, alignItems: 'flex-end' }}>
                  <div className='col' style={{ flex: '1 1 240px' }}><label className='lab' htmlFor='wq'>Authorization numbers</label><input id='wq' className='fld' value={wq} onChange={(e) => setWq(e.target.value)} placeholder='V1234567, V1234568' /></div>
                  <button className='btn' disabled={!wq.trim() || wr === 'busy'} onClick={async () => {
                    setWr('busy');
                    try {
                      const { data } = await supabase.auth.getSession();
                      const res = await fetch('/api/warrants', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (data.session?.access_token || '') }, body: JSON.stringify({ text: wq }) });
                      setWr(await res.json());
                    } catch { setWr({ ok: false, message: 'The check could not run.' }); }
                  }}>Check</button>
                </div>
                {wr === 'busy' && <span className='muted' style={{ fontSize: 14 }} role='status'>Reading the warrant index and the CRM…</span>}
                {wr && wr !== 'busy' && (wr.ok
                  ? <div className='col' style={{ gap: 4 }} role='status'>
                      <span style={{ fontSize: 14, fontWeight: 600, color: wr.passed ? '#067647' : '#B42318' }}>{wr.passed ? 'Clear to follow up' : 'Do not follow up yet'}</span>
                      <span style={{ fontSize: 14 }}>{wr.detail}</span>
                      <span className='muted' style={{ fontSize: 13 }}>Index: {wr.rows} payment lines, last changed {new Date(wr.indexModified).toLocaleDateString()}.{wr.newestFile ? ' Newest file in the folder: ' + wr.newestFile.name + ', ' + new Date(wr.newestFile.modified).toLocaleDateString() + '.' : ''}</span>
                      <span className='muted' style={{ fontSize: 13 }}>{wr.crm?.error ? 'Zion CRM: not reached (' + wr.crm.error + ').' : 'Zion CRM: reached. Payments recorded through ' + (wr.crm?.latestPaidOn || 'none') + '; ' + (wr.crm?.nextSteps ?? '?') + ' items on its what-is-next list.'}</span>
                    </div>
                  : <span className='err' style={{ fontSize: 14 }} role='alert'>{wr.message}</span>)}
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>AI model</h2>
                <p className='muted' style={{ fontSize: 14 }}>Checks that the board can reach the model with the key saved on the server.</p>
                <div className='row' style={{ gap: 10 }}><button className='btn' disabled={mc === 'Checking…'} onClick={checkModel}>Test connection</button>{mc && <span style={{ fontSize: 14 }} role='status'>{mc}</span>}</div>
                {spend && <p className='muted' style={{ fontSize: 14 }}>Model spend: {spend}.</p>}
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>Your agents</h2>
                <p className='muted' style={{ fontSize: 14 }}>Agents you define. Each has a brief in your words and an engine. Triage sends an item to the agent whose brief fits; every draft still goes through the rule checks, the reviewer and your approval. Zion Voc Rehab and Personal Care items always run on the Azure model, whatever the agent's engine.</p>
                <span className='muted' style={{ fontSize: 13 }}>{d.customs.filter((a: any) => a.active).length} on · {d.customs.filter((a: any) => !a.active).length} off</span>
                {d.customs.map((a: any) => (
                  <div key={a.id} className='box col' style={{ padding: 12, gap: 6 }}>
                    <div className='row' style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 14 }}><b>{a.name}</b> <span className='muted'>· {a.engine === 'grok' ? 'Grok, live search' : a.engine === 'grok-light' ? 'Grok, lighter' : 'Azure model'} · {a.home_entity || 'any'} · {a.active ? 'on' : 'off'}</span></span>
                      <div className='row' style={{ gap: 6 }}>
                        <button className='btn' style={{ fontSize: 13 }} onClick={() => setOpenAgent(openAgent === a.id ? '' : a.id)}>{openAgent === a.id ? 'Close' : 'Edit'}</button>
                        {isOwner && <button className={'btn ' + (a.active ? 'warn' : 'go')} style={{ fontSize: 13 }} onClick={() => act(supabase.from('actors').update({ active: !a.active }).eq('id', a.id))}>{a.active ? 'Turn off' : 'Turn on'}</button>}
                      </div>
                    </div>
                    {openAgent === a.id && <AgentEditor a={a} entities={d.entities} isOwner={isOwner} save={(patch: any) => act(supabase.from('actors').update(patch).eq('id', a.id))} remove={() => act(supabase.from('actors').delete().eq('id', a.id))} />}
                  </div>))}
                {isOwner && <div className='col' style={{ gap: 8 }}>
                  <span className='lab'>Add an agent</span>
                  <input className='fld' aria-label='Agent name' value={ca.name} onChange={(e) => setCa({ ...ca, name: e.target.value })} placeholder='Name, for example Deals and acquisitions' />
                  <textarea className='fld' aria-label='Agent brief' rows={4} value={ca.instructions} onChange={(e) => setCa({ ...ca, instructions: e.target.value })} placeholder='What this agent does, in your words. Paste its instructions from Grok.' />
                  <div className='row' style={{ gap: 8, alignItems: 'flex-end' }}>
                    <div className='col' style={{ flex: '1 1 160px' }}><label className='lab' htmlFor='cae'>Engine</label><select id='cae' className='fld' value={ca.engine} onChange={(e) => setCa({ ...ca, engine: e.target.value })}><option value='grok'>Grok, live search (costs most)</option><option value='grok-light'>Grok, lighter, live search</option><option value='azure'>Azure model, no web</option></select></div>
                    <div className='col' style={{ flex: '1 1 140px' }}><label className='lab' htmlFor='cah'>Belongs to</label><select id='cah' className='fld' value={ca.home_entity} onChange={(e) => setCa({ ...ca, home_entity: e.target.value })}>{d.entities.map((e: any) => <option key={e.key} value={e.key}>{e.label}</option>)}</select></div>
                    <button className='btn go' disabled={ca.name.trim().length < 2 || ca.instructions.trim().length < 10} onClick={() => { act(supabase.from('actors').insert({ tenant_id: d.tenant.id, name: ca.name.trim() + (/agent$/i.test(ca.name.trim()) ? '' : ' agent'), kind: 'agent', role: 'custom', instructions: ca.instructions.trim(), engine: ca.engine, home_entity: ca.home_entity })); setCa({ ...ca, name: '', instructions: '' }); }}>Add</button>
                  </div>
                  <div className='row' style={{ gap: 8, alignItems: 'flex-end' }}>
                    <div className='col' style={{ flex: '1 1 200px' }}><label className='lab' htmlFor='nee'>Add a business or area to the board</label><input id='nee' className='fld' value={ne} onChange={(e) => setNe(e.target.value)} placeholder='Wasatch Sports Academy' /></div>
                    <button className='btn' disabled={ne.trim().length < 2} onClick={() => { act(supabase.from('entities').insert({ tenant_id: d.tenant.id, key: ne.trim().slice(0, 40), label: ne.trim().slice(0, 40), sort: 50 })); setNe(''); }}>Add</button>
                  </div>
                </div>}
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>Routines</h2>
                <p className='muted' style={{ fontSize: 14 }}>Standing jobs for your agents: a weekly shortlist, a Friday summary, a monthly report. When one is due, the agent does it and the result arrives in Needs you.</p>
                <p style={{ fontSize: 14 }}><b>Working on its own:</b> {un ? (un.ready ? un.message : 'Off. ' + un.message + ' Until then, mail, routines, watches and agents run only while the board is open in a browser.') : 'checking…'}</p>
                {d.routines.length === 0 && <span className='muted' style={{ fontSize: 14 }}>No routines yet.</span>}
                {d.routines.map((r: any) => (
                  <div key={r.id} className='box col' style={{ padding: 12, gap: 6 }}>
                    <span style={{ fontSize: 14 }}><b>{r.title}</b> <span className='muted'>· {r.agent} · every {r.every_hours >= 24 ? Math.round(r.every_hours / 24) + ' d' : r.every_hours + ' h'} · {r.active ? 'on' : 'paused'}{r.feed === 'zion_next_steps' ? ' · reads the Zion CRM what-is-next list live' : ''}</span></span>
                    <span className='muted' style={{ fontSize: 13 }}>{r.instruction}</span>
                    <span className='muted' style={{ fontSize: 13 }}>{r.last_run_at ? 'Last raised ' + new Date(r.last_run_at).toLocaleString() + '. ' : 'Not raised yet. '}{r.last_result || ''}</span>
                    <div className='row' style={{ gap: 8 }}>
                      <button className='btn' style={{ fontSize: 13 }} disabled={rn === 'busy' || !r.active} onClick={async () => { setRn('busy'); try { const j = await authed('/api/routines/run', { id: r.id }); setRn(j.message || ''); load(); } catch { setRn('It could not be raised.'); } }}>Run now</button>
                      <button className='btn' style={{ fontSize: 13 }} onClick={() => act(supabase.from('routines').update({ active: !r.active }).eq('id', r.id))}>{r.active ? 'Pause' : 'Resume'}</button>
                      {isOwner && <button className='btn warn' style={{ fontSize: 13 }} onClick={() => act(supabase.from('routines').delete().eq('id', r.id))}>Remove</button>}
                    </div>
                  </div>))}
                {rn && rn !== 'busy' && <span style={{ fontSize: 14 }} role='status'>{rn}</span>}
                {isOwner && <div className='col' style={{ gap: 8 }}>
                  <span className='lab'>Add a routine</span>
                  <div className='row' style={{ gap: 8 }}>
                    <div className='col' style={{ flex: '1 1 160px' }}><label className='lab' htmlFor='rta'>Agent</label><select id='rta' className='fld' value={rt.agent} onChange={(e) => setRt({ ...rt, agent: e.target.value })}><option value=''>Choose an agent</option>{d.actors.filter((a: any) => a.kind === 'agent' && ['executor', 'custom', 'researcher', 'marketer'].includes(a.role)).map((a: any) => <option key={a.id}>{a.name}</option>)}</select></div>
                    <div className='col' style={{ flex: '1 1 120px' }}><label className='lab' htmlFor='rth'>How often</label><select id='rth' className='fld' value={rt.every_hours} onChange={(e) => setRt({ ...rt, every_hours: Number(e.target.value) })}><option value={4}>Every 4 hours</option><option value={24}>Daily</option><option value={168}>Weekly</option><option value={720}>Monthly</option></select></div>
                    <div className='col' style={{ flex: '1 1 140px' }}><label className='lab' htmlFor='rte'>Files under</label><select id='rte' className='fld' value={rt.entity} onChange={(e) => setRt({ ...rt, entity: e.target.value })}>{d.entities.map((e: any) => <option key={e.key} value={e.key}>{e.label}</option>)}</select></div>
                  </div>
                  <input className='fld' aria-label='Routine title' value={rt.title} onChange={(e) => setRt({ ...rt, title: e.target.value })} placeholder='Title, for example Weekly operations review' />
                  <textarea className='fld' aria-label='What the agent should do' rows={3} value={rt.instruction} onChange={(e) => setRt({ ...rt, instruction: e.target.value })} placeholder='What the agent should produce each time.' />
                  <div><button className='btn go' disabled={!rt.agent || rt.title.trim().length < 3 || rt.instruction.trim().length < 10} onClick={() => { act(supabase.from('routines').insert({ tenant_id: d.tenant.id, agent: rt.agent, title: rt.title.trim(), instruction: rt.instruction.trim(), every_hours: rt.every_hours, entity: rt.entity })); setRt({ ...rt, title: '', instruction: '' }); }}>Add routine</button></div>
                </div>}
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>Mailbox cleanup</h2>
                <p className='muted' style={{ fontSize: 14 }}>Reads the last 30 days of the connected inboxes and lists the mail that looks like junk — job board notices, applicant systems, webinar invitations, the board's own test copies. Sender and subject patterns decide it, with no AI involved, so it costs nothing.</p>
                <p className='muted' style={{ fontSize: 14 }}>Unread mail, anything with an attachment, anything from a government address and anything whose subject touches money, access or a deadline are never offered. The list arrives in Needs you; approving it moves those messages to Deleted Items, where Outlook keeps them recoverable for about 30 days. Nothing is ever deleted outright.</p>
                <div className='row' style={{ gap: 8, alignItems: 'center' }}>
                  <button className='btn go' disabled={cl === 'busy'} onClick={async () => { setCl('busy'); try { const j = await authed('/api/mail/cleanup', { propose: true }); setCl(j.message || ''); load(); } catch { setCl('It could not be run.'); } }}>Look for junk now</button>
                  {cl && cl !== 'busy' && <span className='muted' style={{ fontSize: 13 }}>{cl}</span>}
                </div>
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>Spending</h2>
                <p className='muted' style={{ fontSize: 14 }}>What the agents cost. Reading mail, the database and the hosting are free; every cent here is a model call. The cap stops the agents for the rest of the day when the day's total reaches it.</p>
                {!d.spend || !d.spend.calls ? <span className='muted' style={{ fontSize: 14 }}>Nothing recorded yet. Spending is counted per call from now on.</span> : <>
                  <span style={{ fontSize: 14 }}><b>${Number(d.spend.today).toFixed(2)} today</b> of ${Number(d.settings.daily_spend_cap_usd).toFixed(2)} · ${Number(d.spend.total).toFixed(2)} over {d.spend.days} days · {d.spend.calls} model calls</span>
                  {[['By agent', d.spend.by_actor], ['By kind of work', d.spend.by_purpose], ['By model', d.spend.by_provider], ['By day', (d.spend.by_day || []).map((r: any) => ({ name: r.day, cost: r.cost, calls: r.calls }))]].map(([label, rows]: any) => (
                    <div key={label} className='col' style={{ gap: 4 }}>
                      <span className='lab'>{label}</span>
                      {(rows || []).slice(0, 10).map((r: any) => (
                        <div key={r.name} className='row' style={{ justifyContent: 'space-between', fontSize: 13 }}>
                          <span>{r.name}</span><span className='muted'>${Number(r.cost).toFixed(2)} · {r.calls} call{r.calls === 1 ? '' : 's'}</span>
                        </div>
                      ))}
                    </div>
                  ))}
                  <p className='muted' style={{ fontSize: 13 }}>Grok's own per-search fee is billed by xAI and is not counted here.</p>
                </>}
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>Watch list</h2>
                <p className='muted' style={{ fontSize: 14 }}>Topics the Research agent looks into with live web and X search: a competitor, a program, a rule, an opportunity. It raises an item in Needs you only when something is new. Public information only; findings are not checked by a person.</p>
                {d.watches.length === 0 && <span className='muted' style={{ fontSize: 14 }}>Nothing is being watched yet.</span>}
                {d.watches.map((w: any) => (
                  <div key={w.id} className='box col' style={{ padding: 12, gap: 6 }}>
                    <span style={{ fontSize: 14 }}><b>{w.topic}</b></span>
                    <span className='muted' style={{ fontSize: 13 }}>{w.entity} · every {w.every_hours} h · {w.active ? 'on' : 'paused'} · {w.last_run_at ? 'last looked ' + new Date(w.last_run_at).toLocaleString() + (w.last_result ? ': ' + w.last_result : '') : w.last_result || 'not looked at yet'}</span>
                    <div className='row' style={{ gap: 8 }}>
                      <button className='btn' style={{ fontSize: 13 }} disabled={wn === 'busy' || !w.active} onClick={async () => { setWn('busy'); try { const j = await authed('/api/watch/run', { id: w.id }); setWn(j.message || ''); load(); } catch { setWn('The look could not run.'); } }}>Look now</button>
                      <button className='btn' style={{ fontSize: 13 }} onClick={() => act(supabase.from('watches').update({ active: !w.active }).eq('id', w.id))}>{w.active ? 'Pause' : 'Resume'}</button>
                      <button className='btn warn' style={{ fontSize: 13 }} onClick={() => act(supabase.from('watches').delete().eq('id', w.id))}>Remove</button>
                    </div>
                  </div>))}
                {wn && wn !== 'busy' && <span style={{ fontSize: 14 }} role='status'>{wn}</span>}
                {wn === 'busy' && <span className='muted' style={{ fontSize: 14 }} role='status'>Looking…</span>}
                <div className='col' style={{ gap: 8 }}>
                  <div className='col'><label className='lab' htmlFor='wtt'>What to watch</label><input id='wtt' className='fld' value={wt.topic} onChange={(e) => setWt({ ...wt, topic: e.target.value })} placeholder='Utah Housing down payment assistance program changes' /></div>
                  <div className='row' style={{ gap: 8, alignItems: 'flex-end' }}>
                    <div className='col' style={{ flex: '1 1 140px' }}><label className='lab' htmlFor='wte'>Files under</label><select id='wte' className='fld' value={wt.entity} onChange={(e) => setWt({ ...wt, entity: e.target.value })}>{d.entities.filter((e: any) => !['Zion Voc Rehab', 'Personal Care'].includes(e.key)).map((e: any) => <option key={e.key} value={e.key}>{e.label}</option>)}</select></div>
                    <div className='col' style={{ flex: '1 1 140px' }}><label className='lab' htmlFor='wth'>How often</label><select id='wth' className='fld' value={wt.every_hours} onChange={(e) => setWt({ ...wt, every_hours: Number(e.target.value) })}><option value={1}>Every hour</option><option value={4}>Every 4 hours</option><option value={12}>Twice a day</option><option value={24}>Daily</option><option value={168}>Weekly</option></select></div>
                    <button className='btn go' disabled={wt.topic.trim().length < 3} onClick={() => { act(supabase.from('watches').insert({ tenant_id: d.tenant.id, topic: wt.topic.trim(), entity: wt.entity, every_hours: wt.every_hours })); setWt({ ...wt, topic: '' }); }}>Add</button>
                  </div>
                </div>
              </div>
              <div className='box card'><h2 style={{ fontSize: 15 }}>Grok and Muse</h2>
                <p className='muted' style={{ fontSize: 14 }}>Grok (xAI) does research, monitoring and fact-checking with live web and X search. Muse (Meta) is connected but parked until its billing is set up; marketing copy is written on the Azure model and fact-checked by Grok. Zion Voc Rehab and Personal Care work never goes to either.</p>
                <div><button className='btn' disabled={pc === 'busy'} onClick={async () => { setPc('busy'); try { setPc(await authed('/api/providers-check')); } catch { setPc({ ok: false, message: 'The check could not run.' }); } }}>Test both connections</button></div>
                {pc === 'busy' && <span className='muted' style={{ fontSize: 14 }} role='status'>Asking both…</span>}
                {pc && pc !== 'busy' && (pc.ok ? <div className='col' style={{ gap: 4 }} role='status'>
                  <span style={{ fontSize: 14, color: pc.grok.ok ? undefined : '#B42318' }}><b>Grok:</b> {pc.grok.ok ? 'connected (' + pc.grok.model + '). Zero data retention: ' + (pc.grok.zdr === 'true' ? 'on' : pc.grok.zdr === 'false' ? 'off' : pc.grok.zdr) + '. Watches and fact-checks use ' + pc.grok.light + '.' + (pc.grok.models ? ' Models on this key: ' + pc.grok.models.join(', ') + '.' : '') : pc.grok.message}</span>
                  <span style={{ fontSize: 14, color: pc.muse.ok ? undefined : '#B42318' }}><b>Muse:</b> {pc.muse.ok ? 'connected (' + pc.muse.model + ').' : pc.muse.message}{pc.muse.models ? ' Models on this key: ' + pc.muse.models.join(', ') + '.' : ''}</span>
                </div> : <span className='err' style={{ fontSize: 14 }} role='alert'>{pc.message}</span>)}
              </div>
            </>
          )}
        </div>

        {selected && <Details key={selected.item_id} item={selected} d={d} color={color} update={update} close={() => setSel('')} authed={authed} reload={load} />}
      </div>
        </div>
      </div>

      {ask && (
        <div className='scrim' role='dialog' aria-modal='true' aria-labelledby='askTitle'
          onMouseDown={(e) => { if (e.target === e.currentTarget) setAsk(null); }}>
          <div className='modal'>
            <h2 id='askTitle'>{ask.title}</h2>
            <p>{ask.body}</p>
            <div className='row'>
              <button className='btn' onClick={() => setAsk(null)}>Leave it</button>
              <button className={'btn ' + (ask.danger ? 'warn' : 'go')} autoFocus
                onClick={() => { const go = ask.run; setAsk(null); go(); }}>{ask.label}</button>
            </div>
          </div>
        </div>
      )}

      {toasts.length > 0 && (
        <div className='toasts' role='status' aria-live='polite'>
          {toasts.map((t) => (
            <div key={t.id} className={'toast' + (t.bad ? ' bad' : '')}>
              <span>{t.text}</span>
              <button className='x' aria-label='Dismiss' onClick={() => setToasts((v) => v.filter((x) => x.id !== t.id))}>×</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AgentEditor({ a, entities, isOwner, save, remove }: any) {
  const [v, setV] = useState({ instructions: a.instructions || '', engine: a.engine, home_entity: a.home_entity || 'Executive' });
  const changed = v.instructions !== (a.instructions || '') || v.engine !== a.engine || v.home_entity !== (a.home_entity || 'Executive');
  return (
    <div className='col' style={{ gap: 8 }}>
      <textarea className='fld' aria-label={'Brief for ' + a.name} rows={6} value={v.instructions} disabled={!isOwner} onChange={(e) => setV({ ...v, instructions: e.target.value })} />
      <div className='row' style={{ gap: 8, alignItems: 'flex-end' }}>
        <div className='col' style={{ flex: '1 1 160px' }}><label className='lab'>Engine<select className='fld' value={v.engine} disabled={!isOwner} onChange={(e) => setV({ ...v, engine: e.target.value })}><option value='grok'>Grok, live search (costs most)</option><option value='grok-light'>Grok, lighter, live search</option><option value='azure'>Azure model, no web</option></select></label></div>
        <div className='col' style={{ flex: '1 1 140px' }}><label className='lab'>Belongs to<select className='fld' value={v.home_entity} disabled={!isOwner} onChange={(e) => setV({ ...v, home_entity: e.target.value })}>{entities.map((e: any) => <option key={e.key} value={e.key}>{e.label}</option>)}</select></label></div>
        {isOwner && <button className='btn go' disabled={!changed || v.instructions.trim().length < 10} onClick={() => save({ instructions: v.instructions.trim(), engine: v.engine, home_entity: v.home_entity })}>Save</button>}
        {isOwner && <button className='btn warn' onClick={remove}>Remove</button>}
      </div>
    </div>
  );
}

const sendAddresses = (entity: string, conns: any[]): string[] => {
  const s = SENDERS[entity];
  const acc = s ? conns.find((c: any) => c.name === s.connection)?.account : '';
  return s && acc ? addresses(entity, acc) : [];
};

function Details({ item, d, color, update, close, authed, reload }: any) {
  const sf = SENDERS[item.entity];
  const sFrom = sendAddresses(item.entity, d.conns);
  const sAccount: string = sFrom[0] || '';
  const subj0 = (String(item.draft_output || '').match(/^\s*subject:\s*(.+)/i) || [])[1] || '';
  // An item that came from an email is a reply: code fills in the sender's address and "Re:" for you to confirm.
  const fromMail = String(item.payload_ref || '').startsWith('mail|');
  const replyTo = fromMail ? (String(item.source_note || '').match(/<([^<>\s]+@[^<>\s]+)>/) || [])[1] || '' : '';
  const replySubj = fromMail ? 'Re: ' + String(item.title || '').replace(/^Email from [^:]*:\s*/, '').replace(/^re:\s*/i, '') : '';
  const [mail, setMail] = useState({ from: sAccount, to: replyTo, cc: '', subject: subj0.trim() || replySubj });
  const [sendState, setSendState] = useState<'' | 'confirm' | 'busy'>('');
  const [sendMsg, setSendMsg] = useState('');
  const wasSent = d.sent.find((s: any) => s.item_id === item.item_id && s.status !== 'failed');
  const [cln, setCln] = useState('');
  const doSend = async () => {
    setSendState('busy'); setSendMsg('');
    try { const j = await authed('/api/send', { item_id: item.item_id, ...mail }); setSendMsg(j.message || (j.ok ? 'Sent.' : 'Not sent.')); reload(); }
    catch { setSendMsg('The send could not be confirmed. Check the Sent folder before trying again.'); }
    setSendState('');
  };
  const [draft, setDraft] = useState<string>(item.draft_output || '');
  const [reason, setReason] = useState('');
  const [assignee, setAssignee] = useState<string>(item.assigned_executor);
  const [moveTo, setMoveTo] = useState('');
  const [checks, setChecks] = useState<any[]>([]);
  useEffect(() => {
    supabase.from('check_results').select('*').eq('item_id', item.item_id).eq('superseded', false).order('id').then(({ data }) => setChecks(data || []));
  }, [item.item_id, item.updated_at]);
  const edited = draft !== (item.draft_output || '');
  const history = d.log.filter((l: any) => l.item_id === item.item_id);
  const moves: string[] = d.transitions.filter((t: any) => t.from_status === item.status).map((t: any) => t.to_status);
  const needsYou = item.status === 'Escalated to Founder';
  const withDraft = (patch: any) => (edited ? { ...patch, draft_output: draft } : patch);
  const sendBack = () => { if (reason.trim()) update(item.item_id, withDraft({ status: 'Needs Revision', review_notes: reason.trim() })); };
  const go = () => {
    if (!moveTo) return;
    if (moveTo === 'Needs Revision') { sendBack(); return; }
    update(item.item_id, withDraft({ status: moveTo }));
    setMoveTo('');
  };
  return (
    <aside className='panel' aria-label='Item details'>
      <div className='panel-body'>
        <div className='row' style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <span className='pill' style={{ background: STATUS_COLOR[item.status] }}>{item.status}</span>
          <button className='btn' style={{ padding: '0 12px', fontSize: 13 }} onClick={close}>Close</button>
        </div>
        <div className='col'>
          <h2 style={{ fontSize: 18, lineHeight: 1.3 }}>{item.title}</h2>
          <span className='muted'>{item.category} · Tier {item.tier} · updated {age(item.updated_at)} ago</span>
        </div>
        <div className='row' style={{ gap: 8 }}>
          <div className='col'><label className='lab' htmlFor='de'>Entity</label>
            <select id='de' className='fld' value={item.entity} onChange={(e) => update(item.item_id, { entity: e.target.value })}>
              {d.entities.map((e: any) => <option key={e.key} value={e.key}>{e.label}</option>)}</select></div>
          <div className='col'><label className='lab' htmlFor='dp'>Priority</label>
            <select id='dp' className='fld' value={item.priority} onChange={(e) => update(item.item_id, { priority: e.target.value })}>
              {PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select></div>
          <div className='col'><label className='lab' htmlFor='dt'>Tier</label>
            <select id='dt' className='fld' value={item.tier} onChange={(e) => update(item.item_id, { tier: Number(e.target.value) })}>
              <option value={1}>1 · no approval</option><option value={2}>2 · standing</option><option value={3}>3 · you decide</option></select></div>
        </div>
        <div className='chain'>
          <div className='box col'><span className='lab'>Source</span><b>{item.source_agent}</b></div>
          <div className='box col'><span className='lab'>Executor / assignee</span><b>{item.assigned_executor}</b></div>
          <div className='box col'><span className='lab'>Reviewer</span><b>{item.reviewer_agent}</b></div>
        </div>
        <div className='col'>
          <label className='lab' htmlFor='asg'>Assign or reassign</label>
          <div className='row' style={{ gap: 8, flexWrap: 'nowrap' }}>
            <select id='asg' className='fld' style={{ flex: 1, minWidth: 0 }} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value='Unassigned'>Unassigned</option>
              {d.actors.filter((a: any) => ['owner', 'executor', 'chief_of_staff', 'delegate', 'staff'].includes(a.role)).map((a: any) => <option key={a.id} value={a.name}>{a.name}</option>)}
            </select>
            <button className='btn' disabled={assignee === item.assigned_executor} onClick={() => update(item.item_id, { assigned_executor: assignee })}>Assign</button>
          </div>
        </div>
        {item.summary && <div className='col'><span className='lab'>Triage summary</span><span style={{ fontSize: 14, lineHeight: 1.45 }}>{item.summary}</span></div>}
        {(item.plan?.missing_info?.length > 0 || item.plan?.compliance_flags?.length > 0) && (
          <div className='col'><span className='lab'>Missing or flagged</span>
            {[...(item.plan.missing_info || []).map((m: string) => 'Missing: ' + m), ...(item.plan.compliance_flags || []).map((m: string) => 'Flag: ' + m)].map((m: string, i: number) => <span key={i} style={{ fontSize: 14, lineHeight: 1.45 }}>{m}</span>)}</div>
        )}
        {item.plan?.execution?.channel && <div className='col'><span className='lab'>Proposed delivery</span><span style={{ fontSize: 14 }}>{item.plan.execution.channel}{item.plan.execution.recipient_or_target ? ' to ' + item.plan.execution.recipient_or_target : ''}. The recipient is typed by a person when it is sent.</span></div>}
        {(item.source_note || item.payload_ref) && (
          <div className='col'><span className='lab'>Where it came from</span>
            <span style={{ fontSize: 14, lineHeight: 1.45 }}>{item.source_note}{item.payload_ref ? ' Record: ' + item.payload_ref : ''}</span></div>
        )}
        <div className='col' style={{ gap: 6 }}>
          <div className='row' style={{ justifyContent: 'space-between' }}>
            <label className='lab' htmlFor='dr'>Proposed draft or action (editable)</label>
            {edited && <span className='lab' style={{ color: '#B54708' }}>Edited, not saved yet</span>}
          </div>
          <textarea id='dr' className='fld' rows={7} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder='No draft yet.' />
          <div><button className='btn' style={{ fontSize: 13 }} disabled={!edited} onClick={() => update(item.item_id, { draft_output: draft })}>Save edit without approving</button></div>
        </div>
        <div className='col' style={{ gap: 6 }}>
          {typeof d?.spend?.by_item?.[item.item_id] === 'number' && <span className='muted' style={{ fontSize: 13 }}>This item has cost ${Number(d.spend.by_item[item.item_id]).toFixed(2)} in model calls.</span>}
          <span className='lab'>Rule checks</span>
          {checks.length === 0 && <span className='muted'>No rule checks have run on this item.</span>}
          {checks.map((c) => <div key={c.id} className='check'><b style={{ color: c.passed ? '#067647' : '#B42318' }}>{c.passed ? 'Passed' : 'Failed'}</b><span>{c.description}{c.detail ? ' (' + c.detail + ')' : ''}</span></div>)}
        </div>
        {item.project?.steps && (
          <div className='col' style={{ gap: 6 }}>
            <span className='lab'>The plan</span>
            <span style={{ fontSize: 14 }}>{item.project.deliverable}</span>
            {item.project.steps.map((st: any, i: number) => {
              const kid = (d.items || []).find((x: any) => x.parent_item === item.item_id && x.step_no === i + 1);
              const where = !kid ? 'not started' : kid.status === 'Completed' || kid.status === 'Approved' ? 'done' : kid.status === 'Escalated to Founder' ? 'needs you' : kid.status.toLowerCase();
              return <div key={i} className='row' style={{ justifyContent: 'space-between', fontSize: 13, gap: 8 }}>
                <span>{i + 1}. {st.produces} <span className='muted'>· {st.agent}</span></span>
                <span className='muted' style={{ whiteSpace: 'nowrap' }}>{where}</span>
              </div>;
            })}
          </div>
        )}
        {item.category === 'Mailbox cleanup' && (
          <div className='col' style={{ gap: 6 }}>
            <span className='lab'>Carry out the cleanup</span>
            {item.plan?.cleanup_done
              ? <span style={{ fontSize: 14 }}>Moved {item.plan.cleanup_done.moved} to Deleted Items on {new Date(item.plan.cleanup_done.at).toLocaleString()}{item.plan.cleanup_done.failed ? '. ' + item.plan.cleanup_done.failed + ' could not be moved.' : '.'} They stay recoverable in Outlook for about 30 days.</span>
              : item.status === 'Approved'
                ? <div className='row' style={{ gap: 8, alignItems: 'center' }}>
                    <button className='btn go' disabled={cln === 'busy'} onClick={async () => { setCln('busy'); try { const j = await authed('/api/mail/cleanup', { item: item.item_id }); setCln(j.message || ''); reload(); } catch { setCln('It could not be carried out.'); } }}>Move {(item.plan?.cleanup || []).length} to Deleted Items</button>
                    {cln && cln !== 'busy' && <span className='muted' style={{ fontSize: 13 }}>{cln}</span>}
                  </div>
                : <span className='muted' style={{ fontSize: 14 }}>Approve this item to move the {(item.plan?.cleanup || []).length} listed messages to Deleted Items. Nothing moves until you do.</span>}
          </div>
        )}
        {item.external && (item.status === 'Approved' || wasSent) && (
          <div className='box col' style={{ padding: 12, gap: 8 }}>
            <span className='lab'>Send</span>
            {wasSent ? <span style={{ fontSize: 14 }}>{wasSent.status === 'sent' ? 'Sent' : 'A send was started and not confirmed. Check the Sent folder'} from {wasSent.from_addr} to {wasSent.to_addr} on {new Date(wasSent.created_at).toLocaleString()}.{wasSent.crm_note ? ' CRM: ' + wasSent.crm_note + '.' : ''}</span>
            : !d.settings.sending_enabled ? <span className='muted' style={{ fontSize: 14 }}>Sending is switched off. Turn it on in Settings, or send this yourself and mark it Completed.</span>
            : !sf ? <span className='muted' style={{ fontSize: 14 }}>No sending mailbox is set for {item.entity} yet. Send this yourself and mark it Completed.</span>
            : !sAccount ? <span className='muted' style={{ fontSize: 14 }}>The mailbox for {item.entity} is not connected. Connect it in Settings.</span>
            : <>
                <div className='col'><label className='lab' htmlFor='sfr'>From</label>
                  <select id='sfr' className='fld' value={mail.from} onChange={(e) => { setMail({ ...mail, from: e.target.value }); setSendState(''); }}>{sFrom.map((a) => <option key={a}>{a}</option>)}</select></div>
                <div className='col'><label className='lab' htmlFor='sto'>{replyTo ? 'To (filled in from the email this answers; check it)' : 'To (you type this; the board never picks a recipient)'}</label>
                  <input id='sto' className='fld' type='email' value={mail.to} onChange={(e) => { setMail({ ...mail, to: e.target.value }); setSendState(''); }} placeholder='name@example.com' /></div>
                <div className='col'><label className='lab' htmlFor='scc'>Copy to (optional, commas between addresses)</label>
                  <input id='scc' className='fld' value={mail.cc} onChange={(e) => { setMail({ ...mail, cc: e.target.value }); setSendState(''); }} /></div>
                <div className='col'><label className='lab' htmlFor='ssu'>Subject</label>
                  <input id='ssu' className='fld' value={mail.subject} onChange={(e) => { setMail({ ...mail, subject: e.target.value }); setSendState(''); }} /></div>
                {edited && <span className='lab' style={{ color: '#B54708' }}>Save your edit first. The saved draft is what gets sent.</span>}
                {sendState === 'confirm'
                  ? <div className='row' style={{ gap: 8 }}><span style={{ fontSize: 14, flex: '1 1 100%' }}>Send from <b>{mail.from}</b> to <b>{mail.to}</b>{mail.cc ? ', copy to ' + mail.cc : ''}? A sent message cannot be recalled.</span>
                      <button className='btn go' onClick={doSend}>Yes, send it</button><button className='btn' onClick={() => setSendState('')}>Cancel</button></div>
                  : <div><button className='btn go' disabled={edited || sendState === 'busy' || !mail.to.trim() || !mail.subject.trim()} onClick={() => setSendState('confirm')}>{sendState === 'busy' ? 'Sending…' : 'Send'}</button></div>}
              </>}
            {sendMsg && <span style={{ fontSize: 14 }} role='status'>{sendMsg}</span>}
          </div>
        )}
        {item.review_notes && <div className='col'><span className='lab'>Reviewer note</span><span style={{ fontSize: 14, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{item.review_notes}</span></div>}
        {(() => {
          // Every question put to you on this item, and what you said. This is the record of what was decided and when.
          const qs = (d.questions || []).filter((q: any) => q.item_id === item.item_id);
          if (!qs.length) return null;
          return (
            <div className='col' style={{ gap: 6 }}>
              <span className='lab'>Questions and your answers</span>
              {qs.map((q: any) => (
                <div key={q.id} style={{ fontSize: 14, lineHeight: 1.45, borderLeft: '3px solid #EAECF0', paddingLeft: 10 }}>
                  <div><b>{q.asked_by}</b> asked, {when(q.asked_at)}: {q.question}</div>
                  {q.answer
                    ? <div style={{ color: '#027A48' }}>You answered, {when(q.answered_at)}: {q.answer}</div>
                    : <div style={{ color: '#B54708' }}>Not answered yet. The item is parked until it is.</div>}
                </div>
              ))}
            </div>
          );
        })()}
        <div className='col' style={{ gap: 6 }}>
          <span className='lab'>History</span>
          {history.map((h: any) => <div key={h.id} className='hist'><span>{when(h.created_at)}</span><span><b>{h.actor}</b> · {h.action === 'status_change' ? h.from_status + ' to ' + h.to_status : h.action.replace('_', ' ')}{h.note && h.action !== 'captured' && h.action !== 'ingested' ? ': ' + h.note : ''}</span></div>)}
        </div>
        <div className='col'>
          <label className='lab' htmlFor='rs'>Reason for sending back (required to send back)</label>
          <textarea id='rs' className='fld' rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        {moves.length > 0 && (
          <div className='col'>
            <label className='lab' htmlFor='mv'>Move by hand</label>
            <div className='row' style={{ gap: 8, flexWrap: 'nowrap' }}>
              <select id='mv' className='fld' style={{ flex: 1, minWidth: 0 }} value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                <option value=''>Choose the next status</option>
                {moves.map((m) => <option key={m}>{m}</option>)}
              </select>
              <button className='btn' disabled={!moveTo || (moveTo === 'Needs Revision' && !reason.trim())} onClick={go}>Move</button>
            </div>
          </div>
        )}
      </div>
      {needsYou && (
        <div className='panel-foot'>
          <button className='btn go' style={{ flex: '1 1 140px' }} onClick={() => update(item.item_id, withDraft({ status: item.external ? 'Approved' : 'Completed' }))}>{item.external ? 'Approve the wording' : 'Mark done'}</button>
          <button className='btn' style={{ flex: '1 1 140px' }} disabled={!reason.trim()} onClick={sendBack}>Send back</button>
          <button className='btn' style={{ flex: '1 1 140px' }} onClick={() => update(item.item_id, { status: 'Completed' })}>Remove</button>
        </div>
      )}
    </aside>
  );
}
