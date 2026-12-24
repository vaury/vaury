import { useState } from 'react';
import { getAddress, isAddress as isAddressStrict, parseEther, zeroAddress, type Address } from 'viem';
const isAddress = (v: string) => isAddressStrict(v.trim(), { strict: false });
const addr = (v: string) => getAddress(v.trim().toLowerCase());
import { api } from '../lib/api.ts';
import { APP_NAME } from '../lib/config.ts';
import { downloadBackup, encryptAndStore, newKey, seedFor, MIN_PASSWORD_LENGTH } from '../lib/pq.ts';
import { agentSpend, createTreasury, deposit, explain, freeze, ownerOp, revoke, sortRecipients, treasuriesOf, NATIVE } from '../lib/treasury.ts';
import { Addr, eth, Modal, PqKeyPanel, short, Status, Tx, useAccount, useAsync, useKeysVersion, when, type Msg } from '../ui.tsx';

type Cfg = { factory: Address; ethCap: string; chainId: number };
const useCfg = () => useAsync<Cfg>(() => api('/v1/config', { auth: false }), []);

export function TreasuryPage({ sel, go }: { sel?: string; go: (p: string) => void }) {
  const acct = useAccount();
  const cfg = useCfg();
  const list = useAsync(async () => (acct && cfg.data ? treasuriesOf(cfg.data.factory, acct) : []), [acct, cfg.data?.factory]);
  const [creating, setCreating] = useState(false);
  if (sel && isAddress(sel)) return <TreasuryDetail address={getAddress(sel)} cfg={cfg.data} onBack={() => go('/app')} />;
  return (
    <div className="stack">
      <h1>Treasury+</h1>
      <p className="lede">An ETH treasury for your AI agent. Your agent can only spend inside the limits you sign. Withdrawals and limit changes need your wallet signature and your post-quantum key, both checked on chain.</p>
      {!acct && <div className="note">Connect your wallet to see or create a treasury.</div>}
      {acct && (
        <div className="card stack">
          <div className="row between"><h2 style={{ margin: 0 }}>Your treasuries</h2><button className="primary" onClick={() => setCreating(true)} disabled={!cfg.data}>Create treasury</button></div>
          {list.loading && <p className="muted">Loading…</p>}
          {list.error && <div className="note bad">{list.error}</div>}
          {list.data && !list.data.length && <p className="muted">No treasury yet. Create one to give an agent bounded access to ETH.</p>}
          {!!list.data?.length && (
            <table><thead><tr><th>#</th><th>Treasury</th><th></th></tr></thead>
              <tbody>{list.data.map((t, i) => <tr key={t}><td>{i}</td><td className="mono">{t}</td><td><button onClick={() => go(`/app/${t}`)}>Open</button></td></tr>)}</tbody></table>
          )}
          {cfg.data && <p className="small muted">Deposit cap per treasury: {eth(cfg.data.ethCap)}. Experimental and unaudited. Use only amounts you can afford to lose.</p>}
        </div>
      )}
      {creating && cfg.data && <CreateWizard cfg={cfg.data} onClose={() => setCreating(false)} onDone={(a) => { setCreating(false); list.reload(); go(`/app/${a}`); }} />}
    </div>
  );
}

function CreateWizard({ cfg, onClose, onDone }: { cfg: Cfg; onClose: () => void; onDone: (a: Address) => void }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [kp] = useState(() => newKey());
  const [fp, setFp] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <Modal onClose={busy ? () => {} : onClose}>
      <h2>Create a treasury</h2>
      {step === 1 && (
        <form className="stack" onSubmit={async (e) => {
          e.preventDefault();
          if (pw.length < MIN_PASSWORD_LENGTH) return setMsg({ kind: 'bad', text: `Use at least ${MIN_PASSWORD_LENGTH} characters.` });
          if (pw !== pw2) return setMsg({ kind: 'bad', text: 'The passwords do not match.' });
          setBusy(true); setMsg({ kind: 'info', text: 'Encrypting your key. This takes a few seconds…' });
          try { const r = await encryptAndStore(kp, pw); setFp(r.fp); setStep(2); setMsg(null); } catch (e2) { setMsg({ kind: 'bad', text: (e2 as Error).message }); } finally { setBusy(false); }
        }}>
          <p className="small">Step 1 of 3. A new post-quantum key (ML-DSA-44) was made in this tab. Choose a password (8+ characters, mix letters, numbers and symbols) to encrypt it. The key never leaves your device.</p>
          <div><label htmlFor="pw">Backup password</label><input id="pw" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></div>
          <div><label htmlFor="pw2">Repeat password</label><input id="pw2" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" /></div>
          <Status msg={msg} />
          <button className="primary" disabled={busy}>Encrypt key</button>
        </form>
      )}
      {step === 2 && (
        <div className="stack">
          <p className="small">Step 2 of 3. Download the encrypted backup and keep it somewhere safe. Without this file and its password, or without your wallet, the funds in the treasury can be locked forever.</p>
          <button onClick={() => { downloadBackup(fp, `treasury-key-${fp.slice(2, 10)}.json`); setSaved(true); }}>Download backup file</button>
          <label className="check"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I saved the file and I remember the password.</label>
          <button className="primary" disabled={!saved} onClick={() => setStep(3)}>Continue</button>
        </div>
      )}
      {step === 3 && (
        <div className="stack">
          <p className="small">Step 3 of 3. Your wallet sends one transaction to the factory. It registers your post-quantum public key and creates your treasury. The key proves it is yours with a signature made in this tab.</p>
          <dl className="kv"><dt>Key fingerprint</dt><dd className="mono">{short(fp)}</dd><dt>Deposit cap</dt><dd>{eth(cfg.ethCap)}</dd></dl>
          <Status msg={msg} />
          <button className="primary" disabled={busy} onClick={async () => {
            setBusy(true); setMsg({ kind: 'info', text: 'Confirm the transaction in your wallet. It uses more gas than a transfer because the key is stored on chain.' });
            try { const r = await createTreasury(cfg.factory, kp); onDone(r.address); } catch (e) { setMsg({ kind: 'bad', text: explain(e) }); } finally { setBusy(false); }
          }}>{busy ? 'Creating…' : 'Create treasury'}</button>
        </div>
      )}
    </Modal>
  );
}

type T = {
  address: Address; owner: Address; guardian: Address; frozen: boolean; freezeEpoch: number; nonce: string; balance: string; ethCap: string; pkFingerprint: string; chainTime: number;
  emergencyStop: { lockedBy: string; reason: string; ts: number } | null;
  allowances: { id: number; agent: Address; revoked: boolean; maxPerTx: string; periodCap: string; periodSeconds: number; totalCap: string; expiry: number; spentInPeriod: string; spentTotal: string; recipients: Address[]; spendable: string; status: string }[];
};

function TreasuryDetail({ address, cfg, onBack }: { address: Address; cfg?: Cfg; onBack: () => void }) {
  const acct = useAccount();
  useKeysVersion();
  const t = useAsync<T>(() => api(`/v1/treasury/${address}`, { auth: false }), [address], 8000);
  const ev = useAsync(() => api(`/v1/treasury/${address}/events?limit=50`, { auth: false }), [address], 8000);
  const [tab, setTab] = useState<'overview' | 'allowances' | 'owner' | 'agent' | 'activity'>('overview');
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const d = t.data;
  const isOwner = !!(d && acct && d.owner === acct);
  const isGuardian = !!(d && acct && d.guardian !== zeroAddress && d.guardian === acct);
  const myAllowances = d && acct ? d.allowances.filter((a) => a.agent === acct) : [];

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true); setMsg({ kind: 'info', text: `${label}: confirm in your wallet…` });
    try { await fn(); setMsg({ kind: 'ok', text: `${label}: done.` }); t.reload(); ev.reload(); } catch (e) { setMsg({ kind: 'bad', text: `${label}: ${explain(e)}` }); } finally { setBusy(false); }
  };
  const seed = () => seedFor(d!.pkFingerprint);

  return (
    <div className="stack">
      <button onClick={onBack} style={{ alignSelf: 'start' }}>← All treasuries</button>
      <div className="row between">
        <div><h1>Treasury</h1><div className="mono small">{address}</div></div>
        <div className="row">
          {d?.frozen ? <span className="pill bad">Frozen</span> : <span className="pill ok">Active</span>}
          {d?.emergencyStop && <span className="pill warn">Gateway emergency stop</span>}
          {isOwner && <span className="pill">You are the owner</span>}
          {isGuardian && <span className="pill">You are the guardian</span>}
        </div>
      </div>
      {t.error && <div className="note bad">{t.error}</div>}
      <Status msg={msg} />
      {d && (
        <>
          <div className="grid g3">
            <div className="card"><div className="muted small">Balance</div><div className="big">{eth(d.balance)}</div><div className="small muted">Cap {eth(d.ethCap)}</div></div>
            <div className="card"><div className="muted small">Allowances</div><div className="big">{d.allowances.filter((a) => a.status === 'active').length} active</div><div className="small muted">{d.allowances.length} total</div></div>
            <div className="card"><div className="muted small">Guardian</div><div className="big" style={{ fontSize: '1.1rem' }}>{d.guardian === zeroAddress ? 'None' : <Addr a={d.guardian} />}</div><div className="small muted">Can only freeze</div></div>
          </div>
          <div className="tabs" role="tablist">
            {(['overview', 'allowances', 'owner', 'agent', 'activity'] as const).map((k) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
                {{ overview: 'Overview', allowances: 'Allowances', owner: 'Owner actions', agent: 'Agent', activity: 'Activity' }[k]}
              </button>
            ))}
          </div>

          {tab === 'overview' && (
            <div className="grid g2">
              <div className="card"><h2>Details</h2>
                <dl className="kv">
                  <dt>Owner</dt><dd><Addr a={d.owner} /></dd>
                  <dt>Key fingerprint</dt><dd className="mono">{short(d.pkFingerprint)}</dd>
                  <dt>Owner nonce</dt><dd>{d.nonce}</dd>
                  <dt>Freeze epoch</dt><dd>{d.freezeEpoch}</dd>
                  <dt>Chain time</dt><dd>{when(d.chainTime * 1000)}</dd>
                </dl>
              </div>
              <div className="card stack"><h2>Deposit ETH</h2>
                {isOwner ? <DepositForm busy={busy} onSubmit={(v) => run('Deposit', () => deposit(address, v))} cap={d.ethCap} bal={d.balance} /> : <p className="muted small">Only the owner wallet can deposit. Plain transfers to the treasury are refused.</p>}
              </div>
            </div>
          )}

          {tab === 'allowances' && (
            <div className="stack">
              <div className="card">
                <h2>Agent allowances</h2>
                {!d.allowances.length && <p className="muted">No allowance yet. Create one to let an agent wallet spend within limits.</p>}
                {!!d.allowances.length && (
                  <table>
                    <thead><tr><th>#</th><th>Agent</th><th>Limits</th><th>Spent</th><th>Can spend now</th><th>Expires</th><th>Status</th><th></th></tr></thead>
                    <tbody>{d.allowances.map((a) => (
                      <tr key={a.id}>
                        <td>{a.id}</td><td><Addr a={a.agent} /></td>
                        <td className="small">{eth(a.maxPerTx)} per tx<br />{eth(a.periodCap)} per {fmtPeriod(a.periodSeconds)}<br />{eth(a.totalCap)} lifetime<br /><span className="muted">{a.recipients.length} recipient{a.recipients.length > 1 ? 's' : ''}</span></td>
                        <td className="small">{eth(a.spentInPeriod)} this period<br />{eth(a.spentTotal)} total</td>
                        <td>{eth(a.spendable)}</td>
                        <td className="small">{when(a.expiry * 1000)}</td>
                        <td><span className={`pill ${a.status === 'active' ? 'ok' : a.status === 'revoked' ? 'bad' : 'warn'}`}>{a.status}</span></td>
                        <td>{isOwner && !a.revoked && <button className="danger" disabled={busy} onClick={() => run(`Revoke allowance ${a.id}`, () => revoke(address, a.id))}>Revoke</button>}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                )}
                <p className="small muted" style={{ marginTop: 10 }}>Revoking is permanent and needs only your wallet. It can only reduce what the agent can do.</p>
              </div>
              {isOwner && <div className="card"><h2>New allowance</h2><PqKeyPanel fp={d.pkFingerprint} /><div style={{ marginTop: 12 }}><AllowanceForm busy={busy} nextId={d.allowances.length} chainTime={d.chainTime}
                onSubmit={(a) => run('Set allowance', () => ownerOp(address, seed(), { kind: 'SetAllowance', ...a }))} /></div></div>}
            </div>
          )}

          {tab === 'owner' && (
            <div className="grid g2">
              <div className="card stack"><h2>Freeze</h2>
                <p className="small">Freezing blocks every agent spend at once. The owner or the guardian can freeze with one transaction. Unfreezing needs both owner signatures.</p>
                {d.frozen ? (
                  isOwner ? <><PqKeyPanel fp={d.pkFingerprint} /><button className="primary" disabled={busy} onClick={() => run('Unfreeze', () => ownerOp(address, seed(), { kind: 'Unfreeze', freezeEpoch: BigInt(d.freezeEpoch) }))}>Unfreeze</button></> : <p className="muted small">Frozen. Only the owner can unfreeze.</p>
                ) : (isOwner || isGuardian) ? <button className="danger" disabled={busy} onClick={() => run('Freeze', () => freeze(address))}>Freeze now</button> : <p className="muted small">Only the owner or guardian can freeze.</p>}
              </div>
              {isOwner && (
                <>
                  <div className="card stack"><h2>Withdraw</h2><PqKeyPanel fp={d.pkFingerprint} />
                    <WithdrawForm busy={busy} me={acct!} bal={d.balance} onSubmit={(to, v) => run('Withdraw', () => ownerOp(address, seed(), { kind: 'Withdraw', asset: NATIVE, recipient: to, amount: parseEther(v) }))} /></div>
                  <div className="card stack"><h2>Guardian</h2>
                    <p className="small">A guardian can freeze the treasury and nothing else. Use a different wallet from the owner. Changing it needs both owner signatures.</p>
                    <PqKeyPanel fp={d.pkFingerprint} />
                    <GuardianForm busy={busy} current={d.guardian} onSubmit={(g) => run('Set guardian', () => ownerOp(address, seed(), { kind: 'SetGuardian', guardian: g }))} /></div>
                </>
              )}
              {!isOwner && <div className="card"><p className="muted">Connect the owner wallet to withdraw or change the guardian.</p></div>}
            </div>
          )}

          {tab === 'agent' && (
            <div className="card stack">
              <h2>Spend as an agent</h2>
              <p className="small">Agents normally spend from their own software. This form does the same thing from the agent wallet, after a Guard check.</p>
              {!myAllowances.length ? <p className="muted">The connected wallet is not an agent on this treasury.</p> :
                <AgentSpendForm busy={busy} treasury={address} allowances={myAllowances} onSpend={(id, to, v) => run('Agent spend', () => agentSpend(address, id, to, v))} />}
            </div>
          )}

          {tab === 'activity' && (
            <div className="card">
              <h2>Activity</h2>
              {!ev.data?.events?.length && <p className="muted">No events yet.</p>}
              {!!ev.data?.events?.length && (
                <table><thead><tr><th>Time</th><th>Event</th><th>Details</th><th>Tx</th></tr></thead>
                  <tbody>{ev.data.events.map((e: any) => <tr key={e.id}><td className="small">{when(e.ts * 1000)}</td><td>{e.name}</td><td className="small">{describe(e)}</td><td><Tx h={e.tx} /></td></tr>)}</tbody></table>
              )}
            </div>
          )}
        </>
      )}
      <p className="small muted">{APP_NAME} Treasury+ is experimental and unaudited. Agents call the contract directly; only the on-chain limits bind them.</p>
    </div>
  );
}

const fmtPeriod = (s: number) => (s % 86400 === 0 ? `${s / 86400} day${s / 86400 > 1 ? 's' : ''}` : s % 3600 === 0 ? `${s / 3600} h` : `${s} s`);
export function describe(e: any) {
  const d = e.data;
  switch (e.name) {
    case 'Deposited': return `${eth(d.amount)} from ${short(d.from)}`;
    case 'Withdrawn': return `${eth(d.amount)} to ${short(d.recipient)}`;
    case 'AgentSpent': return `Allowance ${d.allowanceId}: ${eth(d.amount)} to ${short(d.recipient)}`;
    case 'AllowanceSet': return `Allowance ${d.allowanceId} ${d.created ? 'created' : 'changed'} for ${short(d.agent)}`;
    case 'AllowanceRevoked': return `Allowance ${d.allowanceId} revoked`;
    case 'Frozen': return `By ${short(d.by)}`;
    case 'Unfrozen': return `Epoch ${d.freezeEpoch}`;
    case 'GuardianSet': return `Guardian ${short(d.guardian)}`;
    default: return '';
  }
}

function DepositForm({ busy, onSubmit, cap, bal }: { busy: boolean; onSubmit: (v: string) => void; cap: string; bal: string }) {
  const [v, setV] = useState('');
  const room = BigInt(cap) - BigInt(bal);
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); onSubmit(v); }}>
      <div><label htmlFor="dep">Amount (ETH)</label><input id="dep" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} placeholder="0.0005" /></div>
      <p className="small muted">Room under the cap: {eth(room > 0n ? room : 0n)}</p>
      <button className="primary" disabled={busy || !/^[0-9]*\.?[0-9]+$/.test(v)}>Deposit</button>
    </form>
  );
}

function AllowanceForm({ busy, nextId, chainTime, onSubmit }: { busy: boolean; nextId: number; chainTime: number; onSubmit: (a: any) => void }) {
  const [f, setF] = useState({ agent: '', maxPerTx: '0.0001', periodCap: '0.0003', periodHours: '24', totalCap: '0.0005', days: '7', recipients: '' });
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="stack" onSubmit={(e) => {
      e.preventDefault(); setErr('');
      try {
        if (!isAddress(f.agent)) throw new Error('Agent must be a full wallet address: 0x followed by 40 characters.');
        const recips = f.recipients.split(/[\s,;]+/).map((r) => r.trim()).filter(Boolean);
        if (!recips.length || recips.length > 8 || !recips.every((r) => isAddress(r))) throw new Error('Add 1 to 8 full recipient addresses (0x followed by 40 characters), one per line.');
        const maxPerTx = parseEther(f.maxPerTx), periodCap = parseEther(f.periodCap), totalCap = parseEther(f.totalCap);
        if (!(maxPerTx > 0n && maxPerTx <= periodCap && periodCap <= totalCap)) throw new Error('Limits must be: per transaction ≤ per period ≤ lifetime, and above zero.');
        const days = Number(f.days), hours = Number(f.periodHours);
        if (!(days > 0 && days <= 365) || !(hours > 0 && hours <= 8760)) throw new Error('Period must be up to 365 days, expiry 1 to 365 days.');
        onSubmit({ allowanceId: BigInt(nextId), agent: addr(f.agent), asset: NATIVE, maxPerTx, periodCap, periodSeconds: BigInt(Math.round(hours * 3600)), totalCap, expiry: BigInt(chainTime + Math.round(days * 86400)), recipients: sortRecipients(recips.map(addr)) });
      } catch (e2) { setErr((e2 as Error).message); }
    }}>
      <div><label htmlFor="ag">Agent wallet</label><input id="ag" value={f.agent} onChange={set('agent')} placeholder="0x… the address your agent signs with" /></div>
      <div className="grid g3">
        <div><label htmlFor="m1">Per transaction (ETH)</label><input id="m1" value={f.maxPerTx} onChange={set('maxPerTx')} /></div>
        <div><label htmlFor="m2">Per period (ETH)</label><input id="m2" value={f.periodCap} onChange={set('periodCap')} /></div>
        <div><label htmlFor="m3">Period (hours)</label><input id="m3" value={f.periodHours} onChange={set('periodHours')} /></div>
        <div><label htmlFor="m4">Lifetime (ETH)</label><input id="m4" value={f.totalCap} onChange={set('totalCap')} /></div>
        <div><label htmlFor="m5">Expires in (days)</label><input id="m5" value={f.days} onChange={set('days')} /></div>
      </div>
      <div><label htmlFor="rc">Allowed recipients (1 to 8, one per line)</label><textarea id="rc" rows={3} value={f.recipients} onChange={set('recipients')} placeholder="0x…" /></div>
      {err && <div className="note bad">{err}</div>}
      <button className="primary" disabled={busy}>Sign and create allowance</button>
      <p className="small muted">Your wallet signs the limits (EIP-712), your post-quantum key signs the same limits in this tab, and the contract checks both.</p>
    </form>
  );
}

function WithdrawForm({ busy, me, bal, onSubmit }: { busy: boolean; me: Address; bal: string; onSubmit: (to: Address, v: string) => void }) {
  const [to, setTo] = useState<string>(me); const [v, setV] = useState('');
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (isAddress(to)) onSubmit(addr(to), v); }}>
      <div><label htmlFor="wt">Send to</label><input id="wt" value={to} onChange={(e) => setTo(e.target.value)} /></div>
      <div><label htmlFor="wv">Amount (ETH)</label><div className="row"><input id="wv" value={v} onChange={(e) => setV(e.target.value)} style={{ flex: 1 }} /><button type="button" onClick={() => setV((Number(BigInt(bal)) / 1e18).toString())}>Max</button></div></div>
      <button className="primary" disabled={busy || !isAddress(to) || !/^[0-9]*\.?[0-9]+$/.test(v)}>Sign and withdraw</button>
    </form>
  );
}

function GuardianForm({ busy, current, onSubmit }: { busy: boolean; current: Address; onSubmit: (g: Address) => void }) {
  const [g, setG] = useState(current === zeroAddress ? '' : current);
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); onSubmit(g.trim() ? addr(g) : zeroAddress); }}>
      <div><label htmlFor="gd">Guardian wallet (empty to remove)</label><input id="gd" value={g} onChange={(e) => setG(e.target.value)} placeholder="0x…" /></div>
      <button className="primary" disabled={busy || (!!g.trim() && !isAddress(g))}>Sign and set guardian</button>
    </form>
  );
}

function AgentSpendForm({ busy, treasury, allowances, onSpend }: { busy: boolean; treasury: Address; allowances: T['allowances']; onSpend: (id: number, to: Address, v: string) => void }) {
  const [id, setId] = useState(allowances[0]!.id);
  const a = allowances.find((x) => x.id === id)!;
  const [to, setTo] = useState<string>(a.recipients[0]!);
  const [v, setV] = useState('');
  const [g, setG] = useState<any>(null);
  return (
    <form className="stack" onSubmit={async (e) => {
      e.preventDefault();
      const r = await api('/v1/guard/evaluate', { body: { treasury, allowanceId: id, recipient: to, amountWei: parseEther(v).toString() } }).catch((x) => ({ verdict: 'deny', reasons: [{ level: 'deny', message: (x as Error).message }] }));
      setG(r);
      if (r.verdict !== 'deny') onSpend(id, getAddress(to), v);
    }}>
      <div className="grid g3">
        <div><label htmlFor="sa">Allowance</label><select id="sa" value={id} onChange={(e) => setId(Number(e.target.value))}>{allowances.map((x) => <option key={x.id} value={x.id}>#{x.id} · can spend {eth(x.spendable)}</option>)}</select></div>
        <div><label htmlFor="st">Recipient</label><select id="st" value={to} onChange={(e) => setTo(e.target.value)}>{a.recipients.map((r) => <option key={r} value={r}>{short(r)}</option>)}</select></div>
        <div><label htmlFor="sv">Amount (ETH)</label><input id="sv" value={v} onChange={(e) => setV(e.target.value)} /></div>
      </div>
      {g && <div className={`note ${g.verdict === 'allow' ? 'ok' : g.verdict === 'warn' ? 'warn' : 'bad'}`}>Guard: {g.verdict}. {g.verdict === 'deny' ? 'Nothing was sent. ' : ''}{g.reasons.filter((r: any) => r.level !== 'info').map((r: any) => r.message).join(' ')}</div>}
      <button className="primary" disabled={busy || !/^[0-9]*\.?[0-9]+$/.test(v)}>{busy ? 'Waiting for your wallet…' : 'Check with Guard and spend'}</button>
    </form>
  );
}
