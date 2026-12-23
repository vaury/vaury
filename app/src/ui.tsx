import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { formatEther, getAddress, isAddress, type Address } from 'viem';
import { api, getSession, setSession } from './lib/api.ts';
import { addrUrl, txUrl } from './lib/config.ts';
import { connect, currentAccount, disconnect, onWallet, wallets, walletClient } from './lib/wallet.ts';
import { downloadBackup, hasStored, importBackup, isUnlocked, lockAll, onKeys, unlock } from './lib/pq.ts';

export const useAccount = () => useSyncExternalStore(onWallet, currentAccount);
let sessionVersion = 0;
const sessionSubs = new Set<() => void>();
export const bumpSession = () => { sessionVersion++; sessionSubs.forEach((f) => f()); };
export function useSession() {
  useSyncExternalStore((f) => { sessionSubs.add(f); return () => sessionSubs.delete(f); }, () => sessionVersion);
  const acct = useAccount();
  const s = getSession();
  return s && acct && s.address.toLowerCase() === acct.toLowerCase() ? s : null;
}
export const useKeysVersion = () => { const [v, setV] = useState(0); useEffect(() => { const off = onKeys(() => setV((x) => x + 1)); return () => { off(); }; }, []); return v; };

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], pollMs?: number) {
  const [state, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    set((s) => ({ ...s, loading: true }));
    fn().then((data) => live && set({ data, loading: false }), (e) => live && set({ error: (e as Error).message, loading: false }));
    const t = pollMs ? setInterval(() => fn().then((data) => live && set({ data, loading: false }), () => {}), pollMs) : undefined;
    return () => { live = false; if (t) clearInterval(t); };
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((x) => x + 1) };
}

export const short = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');
export function Addr({ a, full }: { a: string; full?: boolean }) {
  const url = addrUrl(a);
  const t = full ? a : short(a);
  return url ? <a className="mono" href={url} target="_blank" rel="noreferrer" title={a}>{t}</a> : <span className="mono" title={a}>{t}</span>;
}
export function Tx({ h }: { h: string }) {
  const url = txUrl(h);
  return url ? <a className="mono" href={url} target="_blank" rel="noreferrer">{short(h)}</a> : <span className="mono">{short(h)}</span>;
}
export const eth = (wei: string | bigint, dp = 6) => {
  const s = formatEther(BigInt(wei));
  const [i, f = ''] = s.split('.');
  const ff = f.slice(0, dp).replace(/0+$/, '');
  return `${i}${ff ? '.' + ff : ''} ETH`;
};
export const when = (ms: number) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

export function Status({ msg }: { msg: { kind: 'ok' | 'bad' | 'warn' | 'info'; text: string } | null }) {
  if (!msg) return null;
  return <div className={`note ${msg.kind === 'info' ? '' : msg.kind}`} role="status">{msg.text}</div>;
}
export type Msg = { kind: 'ok' | 'bad' | 'warn' | 'info'; text: string } | null;

export function Modal({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  return <div className="modal-bg" onClick={onClose}><div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>{children}</div></div>;
}

export function WalletButton() {
  const acct = useAccount();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  if (acct) return <button onClick={() => { disconnect(); lockAll(); }} title="Disconnect">{short(acct)}</button>;
  const list = wallets();
  return (
    <>
      <button className="primary" onClick={() => setOpen(true)}>Connect wallet</button>
      {open && (
        <Modal onClose={() => setOpen(false)}>
          <h2>Connect a wallet</h2>
          {!list.length && <p className="muted">No browser wallet found. Install one (for example MetaMask or Rabby) and reload.</p>}
          <div className="stack">
            {list.map((w) => (
              <button key={w.rdns} style={{ width: '100%', textAlign: 'left' }} onClick={async () => {
                setErr('');
                try { await connect(w); setOpen(false); } catch (e) { setErr((e as Error).message); }
              }}>{w.icon && <img src={w.icon} alt="" width={18} height={18} style={{ verticalAlign: 'middle', marginRight: 8 }} />}{w.name}</button>
            ))}
          </div>
          {err && <p className="note bad" style={{ marginTop: 10 }}>{err}</p>}
        </Modal>
      )}
    </>
  );
}

export function SignIn({ why }: { why?: string }) {
  const acct = useAccount();
  const s = useSession();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!acct) return <div className="note">Connect your wallet to continue.</div>;
  if (s) return null;
  return (
    <div className="note">
      <p>{why ?? 'Sign a free message with your wallet to use this page.'} No transaction, no gas.</p>
      <button className="primary" disabled={busy} onClick={async () => {
        setBusy(true); setErr('');
        try {
          const { message } = await api('/v1/auth/nonce', { body: { address: acct }, auth: false });
          const w = walletClient();
          const signature = await w.signMessage({ account: w.account!, message });
          setSession(await api('/v1/auth/verify', { body: { address: acct, signature }, auth: false }));
          bumpSession();
        } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
      }}>{busy ? 'Waiting for your wallet…' : 'Sign in with wallet'}</button>
      {err && <p className="note bad" style={{ marginTop: 8 }}>{err}</p>}
    </div>
  );
}

/** Lets the owner unlock (or import) the post-quantum key for a treasury fingerprint. */
export function PqKeyPanel({ fp }: { fp: string }) {
  useKeysVersion();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [file, setFile] = useState('');
  const save = () => downloadBackup(fp, `treasury-key-${fp.slice(2, 10)}.json`);
  if (isUnlocked(fp)) return <div className="row"><span className="pill ok">Post-quantum key unlocked</span><button onClick={lockAll}>Lock</button><button onClick={save} title="Download the encrypted backup file again">Download backup</button></div>;
  const stored = hasStored(fp);
  return (
    <form className="stack" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr('');
      try {
        if (stored) await unlock(fp, pw);
        else {
          if (!file) throw new Error('Choose your backup file.');
          const got = await importBackup(file, pw);
          if (got !== fp.toLowerCase()) throw new Error('That backup is for a different treasury key.');
        }
        setPw('');
      } catch (e2) { setErr((e2 as Error).message); } finally { setBusy(false); }
    }}>
      <p className="small muted">{stored ? 'Owner actions need your post-quantum key. Enter the backup password to unlock it in this tab.' : 'This browser does not hold the post-quantum key for this treasury. Import your backup file.'}</p>
      {!stored && <input type="file" accept="application/json,.json" aria-label="Backup file" onChange={async (e) => setFile(await e.target.files?.[0]?.text() ?? '')} />}
      <div className="row">
        <input type="password" placeholder="Backup password" value={pw} onChange={(e) => setPw(e.target.value)} style={{ flex: 1, minWidth: 180 }} autoComplete="current-password" />
        <button className="primary" disabled={busy || !pw}>{busy ? 'Unlocking…' : stored ? 'Unlock' : 'Import and unlock'}</button>
      </div>
      {err && <div className="note bad">{err}</div>}
    </form>
  );
}

export function TreasuryInput({ value, onChange }: { value: string; onChange: (a: Address | '') => void }) {
  const acct = useAccount();
  const mine = useAsync(async () => (acct ? (await api(`/v1/radar/owner/${acct}`, { auth: false })).treasuries as { address: string }[] : []), [acct]);
  const [raw, setRaw] = useState(value);
  useEffect(() => setRaw(value), [value]);
  return (
    <div className="row">
      {!!mine.data?.length && (
        <select style={{ width: 'auto' }} value={value.toLowerCase()} onChange={(e) => onChange(e.target.value ? getAddress(e.target.value) : '')} aria-label="My treasuries">
          <option value="">My treasuries…</option>
          {mine.data.map((t) => <option key={t.address} value={t.address}>{short(t.address)}</option>)}
        </select>
      )}
      <input placeholder="Treasury address 0x…" value={raw} style={{ flex: 1, minWidth: 260 }} aria-label="Treasury address"
        onChange={(e) => { setRaw(e.target.value); onChange(isAddress(e.target.value) ? getAddress(e.target.value) : ''); }} />
    </div>
  );
}
