import { createClient } from '@supabase/supabase-js';

// The publishable key is safe in the browser: row-level security decides what a signed-in member can see.
export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);
