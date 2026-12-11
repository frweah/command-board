export const dynamic = 'force-dynamic';

// Google returns here. The one-time code is passed to a page of the board, where the member's own sign-in finishes the job.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const to = new URL('/google-callback', req.url);
  for (const k of ['code', 'state', 'error']) { const v = u.searchParams.get(k); if (v) to.searchParams.set(k, v); }
  return Response.redirect(to.toString(), 302);
}
