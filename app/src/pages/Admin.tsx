import { useEffect, useState } from 'react';
import { api } from '../lib/api.ts';
import { SignIn, Status, useAccount, useAsync, useSession, type Msg } from '../ui.tsx';

export function AdminPage() {
  const acct = useAccount();
  const s = useSession();
  const me = useAsync<{ admin: boolean }>(async () => (s ? api('/v1/admin/me') : { admin: false }), [s?.token]);
  const site = useAsync<any>(() => api('/v1/site', { auth: false }), []);
  const [f, setF] = useState({ tokenCa: '', xUrl: '', githubUrl: '' });
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (site.data) setF({ tokenCa: site.data.tokenCa, xUrl: site.data.xUrl, githubUrl: site.data.githubUrl }); }, [site.data]);
  return (
    <div className="stack" style={{ maxWidth: 640 }}>
      <h1>Admin</h1>
      <p className="lede">Site settings shown on the landing page. Changes go live at once, without a rebuild.</p>
      {!acct && <div className="note">Connect the admin wallet.</div>}
      <SignIn why="Sign in with the admin wallet." />
      {s && me.data && !me.data.admin && <div className="note bad">Not an admin wallet.</div>}
      {s && me.data?.admin && (
        <form className="card stack" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setMsg(null);
          try { await api('/v1/admin/site', { method: 'PUT', body: { tokenCa: f.tokenCa.trim(), xUrl: f.xUrl.trim(), githubUrl: f.githubUrl.trim() } }); setMsg({ kind: 'ok', text: 'Saved. The landing page shows it now.' }); site.reload(); }
          catch (e2) { setMsg({ kind: 'bad', text: (e2 as Error).message }); } finally { setBusy(false); }
        }}>
          <h2>Website</h2>
          <div><label htmlFor="a1">$VAURY token CA</label><input id="a1" value={f.tokenCa} onChange={(e) => setF({ ...f, tokenCa: e.target.value })} placeholder="0x… (empty = CA coming soon)" /></div>
          <div><label htmlFor="a2">X profile link</label><input id="a2" value={f.xUrl} onChange={(e) => setF({ ...f, xUrl: e.target.value })} placeholder="https://x.com/…" /></div>
          <div><label htmlFor="a3">GitHub link</label><input id="a3" value={f.githubUrl} onChange={(e) => setF({ ...f, githubUrl: e.target.value })} placeholder="https://github.com/…" /></div>
          <Status msg={msg} />
          <button className="primary" disabled={busy}>Save</button>
        </form>
      )}
    </div>
  );
}
