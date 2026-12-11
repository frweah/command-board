import { createClient } from '@supabase/supabase-js';

// The signed-in member behind a request, with a database client that acts as them. Null when not signed in.
export async function member(req: Request) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: { headers: { Authorization: 'Bearer ' + token } }, auth: { persistSession: false },
  });
  const { data } = await sb.auth.getUser(token);
  return data?.user ? { sb, user: data.user } : null;
}
