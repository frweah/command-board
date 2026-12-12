import { createClient } from '@supabase/supabase-js';

const client = (token: string) => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
  global: { headers: { Authorization: 'Bearer ' + token } }, auth: { persistSession: false },
});

// Unattended runs are set up when all three are saved on the server: the scheduler's shared secret and the
// runner account's sign-in. Vercel sends the secret with every scheduled call.
export const unattendedReady = () => String(process.env.CRON_SECRET || '').length >= 16 && Boolean(process.env.BOARD_RUNNER_EMAIL && process.env.BOARD_RUNNER_PASSWORD);

// The signed-in member behind a request, with a database client that acts as them. Null when not signed in.
// A scheduled call is accepted only by the routes that pass scheduler: true (reading mail, raising routines and
// watches, running the agents). It signs in as the runner account, an ordinary member of the board, so row-level
// security and every database guard apply to it exactly as they do to a person. Sending never accepts it.
export async function member(req: Request, opts: { scheduler?: boolean } = {}) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  if (unattendedReady() && token === process.env.CRON_SECRET) {
    if (!opts.scheduler) return null;
    const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    const { data } = await anon.auth.signInWithPassword({ email: process.env.BOARD_RUNNER_EMAIL!, password: process.env.BOARD_RUNNER_PASSWORD! });
    return data?.session && data.user ? { sb: client(data.session.access_token), user: data.user, scheduler: true } : null;
  }
  const sb = client(token);
  const { data } = await sb.auth.getUser(token);
  return data?.user ? { sb, user: data.user, scheduler: false } : null;
}
