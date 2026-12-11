'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

// Microsoft sends the owner back here. The page hands the one-time code to the server, which stores the connection.
export default function MsCallback() {
  const [note, setNote] = useState('Finishing the Microsoft connection…');
  useEffect(() => {
    (async () => {
      const q = new URLSearchParams(window.location.search);
      if (q.get('error')) { setNote('Microsoft did not complete the sign-in: ' + (q.get('error_description') || q.get('error') || '').split('\n')[0].slice(0, 200)); return; }
      const { data } = await supabase.auth.getSession();
      const res = await fetch('/api/ms/exchange', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (data.session?.access_token || '') },
        body: JSON.stringify({ code: q.get('code'), state: q.get('state') }),
      });
      const j = await res.json().catch(() => ({ ok: false, message: 'The connection failed.' }));
      if (j.ok) { window.location.replace('/'); return; }
      setNote(j.message || 'The connection failed.');
    })();
  }, []);
  return <div className='login box'><h1 style={{ fontSize: 22 }}>Microsoft connection</h1><p className='muted' role='status'>{note}</p><p><a href='/'>Back to the board</a></p></div>;
}
