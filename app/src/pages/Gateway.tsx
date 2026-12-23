import { useState } from 'react';
import { isAddress, parseEther, type Address } from 'viem';
import { api } from '../lib/api.ts';
import { API, APP_NAME } from '../lib/config.ts';
import { describe } from './Treasury.tsx';
import { Addr, eth, SignIn, Status, TreasuryInput, Tx, useAccount, useAsync, useSession, when, type Msg } from '../ui.tsx';

function usePick() { const [t, setT] = useState<Address | ''>(''); return { t, setT }; }

export function GuardPage() {
  const { t, setT } = usePick();
  const s = useSession();
  const g = useAsync(async () => (t ? api(`/v1/guard/${t}`, { auth: false }) : null), [t]);
  const tr = useAsync(async () => (t ? api(`/v1/treasury/${t}`, { auth: false }) : null), [t]);
  const acct = useAccount();
  const isOwner = !!(tr.data && acct && tr.data.owner === acct);
  const [f, setF] = useState({ allowanceId: '0', recipient: '', amount: '' });
  const [res, setRes] = useState<any>(null);
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <div className="stack">
      <h1>Guard</h1>
      <p className="lede">Check a planned agent spend before it is sent. Guard simulates the exact call on chain and applies the owner's policy. It is advisory: it cannot block an agent that calls the contract directly. Only the on-chain allowance does that.</p>
      <div className="card"><label>Treasury</label><TreasuryInput value={t} onChange={setT} /></div>
      {t && (
        <div className="grid g2">
          <form className="card stack" onSubmit={async (e) => {
            e.preventDefault(); setRes(null);
            try { setRes(await api('/v1/guard/evaluate', { body: { treasury: t, allowanceId: Number(f.allowanceId), recipient: f.recipient, amountWei: parseEther(f.amount).toString() } })); g.reload(); }
            catch (e2) { setRes({ verdict: 'error', reasons: [{ level: 'deny', message: (e2 as Error).message }] }); }
          }}>
            <h2>Check a spend</h2>
            <div className="grid g3">
              <div><label htmlFor="ga">Allowance #</label><input id="ga" value={f.allowanceId} onChange={(e) => setF({ ...f, allowanceId: e.target.value })} /></div>
              <div><label htmlFor="gv">Amount (ETH)</label><input id="gv" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
            </div>
            <div><label htmlFor="gr">Recipient</label><input id="gr" value={f.recipient} onChange={(e) => setF({ ...f, recipient: e.target.value })} placeholder="0x…" /></div>
            <button className="primary" disabled={!isAddress(f.recipient) || !/^[0-9]*\.?[0-9]+$/.test(f.amount)}>Check</button>
            {res && (
              <div className={`note ${res.verdict === 'allow' ? 'ok' : res.verdict === 'warn' ? 'warn' : 'bad'}`}>
                <strong>{res.verdict === 'allow' ? 'Allow' : res.verdict === 'warn' ? 'Allow with warnings' : res.verdict === 'deny' ? 'Deny' : 'Error'}</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{res.reasons.map((r: any, i: number) => <li key={i}>{r.message}</li>)}</ul>
              </div>
            )}
          </form>
          <div className="card stack">
            <h2>Owner policy</h2>
            {g.data && <PolicyEditor treasury={t} policy={g.data.policy} canEdit={isOwner && !!s} onSaved={g.reload} />}
            {isOwner && !s && <SignIn why="Sign in to edit the policy." />}
            {!isOwner && <p className="small muted">Only the treasury owner can edit the policy.</p>}
            <Status msg={msg} />
          </div>
          <div className="card" style={{ gridColumn: '1 / -1' }}>
            <h2>Recent checks</h2>
            {!g.data?.checks?.length ? <p className="muted">No checks yet.</p> : (
              <table><thead><tr><th>Time</th><th>Verdict</th><th>Spend</th><th>Source</th></tr></thead>
                <tbody>{g.data.checks.map((c: any) => <tr key={c.id}><td className="small">{when(c.ts)}</td><td><span className={`pill ${c.verdict === 'allow' ? 'ok' : c.verdict === 'warn' ? 'warn' : 'bad'}`}>{c.verdict}</span></td>
                  <td className="small">#{c.input.allowanceId} · {eth(c.input.amountWei)} to <Addr a={c.input.recipient} /></td><td className="small mono">{c.source}</td></tr>)}</tbody></table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function PolicyEditor({ treasury, policy, canEdit, onSaved }: { treasury: string; policy: any; canEdit: boolean; onSaved: () => void }) {
  const [p, setP] = useState({
    maxShareOfBalancePct: String(policy.maxShareOfBalancePct), denyRecipients: policy.denyRecipients.join('\n'),
    labels: Object.entries(policy.labels).map(([a, l]) => `${a} ${l}`).join('\n'), requireLabeledRecipient: policy.requireLabeledRecipient,
    hours: policy.allowedHoursUtc ? policy.allowedHoursUtc.join('-') : '', maxSpendsPerHour: policy.maxSpendsPerHour ? String(policy.maxSpendsPerHour) : '',
  });
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <form className="stack" onSubmit={async (e) => {
      e.preventDefault(); setMsg(null);
      try {
        const labels: Record<string, string> = {};
        for (const line of p.labels.split('\n').map((l) => l.trim()).filter(Boolean)) { const [a, ...rest] = line.split(/\s+/); labels[a!] = rest.join(' ') || 'labeled'; }
        const hrs = p.hours.trim() ? p.hours.split('-').map((x: string) => Number(x.trim())) : null;
        await api(`/v1/guard/${treasury}/policy`, { method: 'PUT', body: {
          maxShareOfBalancePct: Number(p.maxShareOfBalancePct), denyRecipients: p.denyRecipients.split(/[\s,]+/).filter(Boolean), labels,
          requireLabeledRecipient: p.requireLabeledRecipient, allowedHoursUtc: hrs, maxSpendsPerHour: p.maxSpendsPerHour ? Number(p.maxSpendsPerHour) : null,
        } });
        setMsg({ kind: 'ok', text: 'Policy saved.' }); onSaved();
      } catch (e2) { setMsg({ kind: 'bad', text: (e2 as Error).message }); }
    }}>
      <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0 }} className="stack">
        <div className="grid g3">
          <div><label htmlFor="p1">Max % of balance per spend</label><input id="p1" value={p.maxShareOfBalancePct} onChange={(e) => setP({ ...p, maxShareOfBalancePct: e.target.value })} /></div>
          <div><label htmlFor="p2">Allowed hours UTC (e.g. 8-20)</label><input id="p2" value={p.hours} onChange={(e) => setP({ ...p, hours: e.target.value })} /></div>
          <div><label htmlFor="p3">Max spends per hour</label><input id="p3" value={p.maxSpendsPerHour} onChange={(e) => setP({ ...p, maxSpendsPerHour: e.target.value })} /></div>
        </div>
        <div><label htmlFor="p4">Blocked recipients</label><textarea id="p4" rows={2} value={p.denyRecipients} onChange={(e) => setP({ ...p, denyRecipients: e.target.value })} /></div>
        <div><label htmlFor="p5">Recipient labels (address, space, label)</label><textarea id="p5" rows={3} value={p.labels} onChange={(e) => setP({ ...p, labels: e.target.value })} /></div>
        <label className="check"><input type="checkbox" checked={p.requireLabeledRecipient} onChange={(e) => setP({ ...p, requireLabeledRecipient: e.target.checked })} /> Only allow labeled recipients</label>
        {canEdit && <button className="primary">Save policy</button>}
      </fieldset>
      <Status msg={msg} />
    </form>
  );
}

export function SentinelPage() {
  const { t, setT } = usePick();
  const acct = useAccount();
  const s = useSession();
  const tr = useAsync(async () => (t ? api(`/v1/treasury/${t}`, { auth: false }) : null), [t]);
  const sn = useAsync(async () => (t ? api(`/v1/sentinel/${t}`) : null), [t, s?.token], 8000);
  const isOwner = !!(tr.data && acct && tr.data.owner === acct);
  const isGuardian = !!(tr.data && acct && tr.data.guardian === acct);
  const [msg, setMsg] = useState<Msg>(null);
  const [reason, setReason] = useState('');
  const act = async (path: string, body: unknown, ok: string) => {
    try { await api(path, { body }); setMsg({ kind: 'ok', text: ok }); sn.reload(); } catch (e) { setMsg({ kind: 'bad', text: (e as Error).message }); }
  };
  return (
    <div className="stack">
      <h1>Sentinel</h1>
      <p className="lede">Sentinel watches your treasury's on-chain activity while the service is awake and raises incidents. Its emergency stop makes Guard and the agent gateway refuse; it does not freeze funds. To stop the agent on chain, use Freeze on the treasury.</p>
      <div className="card"><label>Treasury</label><TreasuryInput value={t} onChange={setT} /></div>
      {t && sn.data && (
        <div className="grid g2">
          <div className="card stack">
            <h2>Emergency stop</h2>
            {sn.data.emergencyStop ? (
              <div className="note warn">On since {when(sn.data.emergencyStop.ts)}. {sn.data.emergencyStop.reason}. Set by {sn.data.emergencyStop.lockedBy}.</div>
            ) : <div className="note ok">Off. Guard and the agent gateway work normally.</div>}
            {(isOwner || isGuardian) && !s && <SignIn why="Sign in to use the emergency stop." />}
            {(isOwner || isGuardian) && s && !sn.data.emergencyStop && (
              <div className="row"><input placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} style={{ flex: 1 }} />
                <button className="danger" onClick={() => act(`/v1/sentinel/${t}/stop`, { reason: reason || 'manual' }, 'Emergency stop is on.')}>Turn on emergency stop</button></div>
            )}
            {isOwner && s && sn.data.emergencyStop && <button className="primary" onClick={() => act(`/v1/sentinel/${t}/recover`, {}, 'Recovered. The emergency stop is off.')}>Recover (owner)</button>}
            {!isOwner && !isGuardian && <p className="small muted">Only the owner or guardian can turn it on. Only the owner can clear it.</p>}
            <Status msg={msg} />
          </div>
          <div className="card stack">
            <h2>Watch rules</h2>
            <RulesEditor treasury={t} rules={sn.data.rules} canEdit={isOwner && !!s} onSaved={sn.reload} />
          </div>
          <div className="card" style={{ gridColumn: '1 / -1' }}>
            <h2>Incidents</h2>
            {!sn.data.incidents.length ? <p className="muted">Nothing yet.</p> : (
              <table><thead><tr><th>Time</th><th>Level</th><th>Kind</th><th>What happened</th></tr></thead>
                <tbody>{sn.data.incidents.map((i: any) => <tr key={i.id}><td className="small">{when(i.ts)}</td>
                  <td><span className={`pill ${i.level === 'critical' ? 'bad' : i.level === 'warn' ? 'warn' : ''}`}>{i.level}</span></td><td className="small mono">{i.kind}</td><td className="small">{i.message}</td></tr>)}</tbody></table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function RulesEditor({ treasury, rules, canEdit, onSaved }: { treasury: string; rules: any; canEdit: boolean; onSaved: () => void }) {
  const [r, setR] = useState({ ...rules, maxSpendsPerHour: String(rules.maxSpendsPerHour), telegramChatId: rules.telegramChatId === 'set' ? '' : rules.telegramChatId ?? '' });
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <form className="stack" onSubmit={async (e) => {
      e.preventDefault();
      try {
        await api(`/v1/sentinel/${treasury}/rules`, { method: 'PUT', body: { largeSpendEth: r.largeSpendEth, maxSpendsPerHour: Number(r.maxSpendsPerHour), flagSpendsWithoutGuard: r.flagSpendsWithoutGuard, autoLockOnCritical: r.autoLockOnCritical, telegramChatId: r.telegramChatId || null } });
        setMsg({ kind: 'ok', text: 'Rules saved.' }); onSaved();
      } catch (e2) { setMsg({ kind: 'bad', text: (e2 as Error).message }); }
    }}>
      <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0 }} className="stack">
        <div className="grid g3">
          <div><label htmlFor="r1">Large spend (ETH)</label><input id="r1" value={r.largeSpendEth} onChange={(e) => setR({ ...r, largeSpendEth: e.target.value })} /></div>
          <div><label htmlFor="r2">Max spends per hour</label><input id="r2" value={r.maxSpendsPerHour} onChange={(e) => setR({ ...r, maxSpendsPerHour: e.target.value })} /></div>
          <div><label htmlFor="r3">Telegram chat id (optional)</label><input id="r3" value={r.telegramChatId} onChange={(e) => setR({ ...r, telegramChatId: e.target.value })} /></div>
        </div>
        <label className="check"><input type="checkbox" checked={r.flagSpendsWithoutGuard} onChange={(e) => setR({ ...r, flagSpendsWithoutGuard: e.target.checked })} /> Flag spends that skipped Guard (detected after they are mined)</label>
        <label className="check"><input type="checkbox" checked={r.autoLockOnCritical} onChange={(e) => setR({ ...r, autoLockOnCritical: e.target.checked })} /> Turn on the emergency stop automatically on a critical incident</label>
        {canEdit && <button className="primary">Save rules</button>}
      </fieldset>
      {!canEdit && <p className="small muted">Sign in as the owner to change the rules.</p>}
      <Status msg={msg} />
    </form>
  );
}

export function RadarPage() {
  const st = useAsync(() => api('/v1/radar/stats', { auth: false }), [], 10000);
  const { t, setT } = usePick();
  const ev = useAsync(async () => (t ? api(`/v1/treasury/${t}/events?limit=100`, { auth: false }) : null), [t], 10000);
  return (
    <div className="stack">
      <h1>Radar</h1>
      <p className="lede">Public activity of every treasury made by the factory, read from the chain.</p>
      {st.data && (
        <div className="grid g3">
          {[['Treasuries', st.data.treasuries], ['Owners', st.data.owners], ['Allowances created', st.data.allowances], ['Agent spends', st.data.agentSpends], ['Freezes', st.data.freezes]].map(([k, v]) => (
            <div className="card" key={k as string}><div className="muted small">{k}</div><div className="big">{v as number}</div></div>
          ))}
        </div>
      )}
      <div className="card"><label>Look up a treasury</label><TreasuryInput value={t} onChange={setT} /></div>
      <div className="card">
        <h2>{t ? 'Treasury activity' : 'Latest activity'}</h2>
        <table><thead><tr><th>Time</th>{!t && <th>Treasury</th>}<th>Event</th>{t && <th>Details</th>}<th>Tx</th></tr></thead>
          <tbody>{(t ? ev.data?.events ?? [] : st.data?.recent ?? []).map((e: any, i: number) => (
            <tr key={i}><td className="small">{when(e.ts * 1000)}</td>{!t && <td><button className="mono small" style={{ padding: '2px 6px' }} onClick={() => setT(e.treasury)}>{e.treasury.slice(0, 10)}…</button></td>}<td>{e.name}</td>{t && <td className="small">{describe(e)}</td>}<td><Tx h={e.tx} /></td></tr>
          ))}</tbody></table>
      </div>
    </div>
  );
}

export function McpPage() {
  const s = useSession();
  const cfg = useAsync(() => api('/v1/config', { auth: false }), []);
  const keys = useAsync(async () => (s ? api('/v1/keys') : { keys: [] }), [s?.token]);
  const [t, setT] = useState<Address | ''>('');
  const [f, setF] = useState({ label: '', allowanceId: '0', scopes: { read: true, guard: true, prepare: true, paper: true } as Record<string, boolean> });
  const [secret, setSecret] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const url = `${API}/mcp`;
  return (
    <div className="stack">
      <h1>MCP for agents</h1>
      <p className="lede">Give your agent one server URL and a key scoped to one treasury. It can read the treasury, ask Guard, get an unsigned spend to sign with its own wallet, and paper trade. The server never signs or sends anything.</p>
      <div className="grid g2">
        <div className="card stack">
          <h2>Connect your agent</h2>
          <p className="small">Add this to any MCP client that supports a remote server URL:</p>
          <textarea readOnly rows={9} value={JSON.stringify({ mcpServers: { [APP_NAME.toLowerCase().replace(/\s+/g, '-')]: { url, headers: { Authorization: 'Bearer YOUR_KEY' } } } }, null, 2)} />
          <h3>Tools</h3>
          <table><tbody>{(cfg.data?.tools ?? []).map((x: any) => <tr key={x.name}><td className="mono small">{x.name}</td><td className="small"><span className="pill">{x.scope}</span> {x.description}</td></tr>)}</tbody></table>
        </div>
        <div className="card stack">
          <h2>API keys</h2>
          <SignIn why="Sign in to create and manage keys." />
          {s && (
            <form className="stack" onSubmit={async (e) => {
              e.preventDefault(); setMsg(null); setSecret('');
              try {
                const r = await api('/v1/keys', { body: { treasury: t, allowanceId: f.allowanceId === '' ? null : Number(f.allowanceId), label: f.label || 'agent', scopes: Object.entries(f.scopes).filter(([, v]) => v).map(([k]) => k) } });
                setSecret(r.secret); keys.reload();
              } catch (e2) { setMsg({ kind: 'bad', text: (e2 as Error).message }); }
            }}>
              <div><label>Treasury (you must be the owner)</label><TreasuryInput value={t} onChange={setT} /></div>
              <div className="grid g3">
                <div><label htmlFor="kl">Label</label><input id="kl" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="trading bot" /></div>
                <div><label htmlFor="ka">Allowance # (empty = any)</label><input id="ka" value={f.allowanceId} onChange={(e) => setF({ ...f, allowanceId: e.target.value })} /></div>
              </div>
              <div className="row small">{Object.keys(f.scopes).map((k) => <label key={k} className="check"><input type="checkbox" checked={f.scopes[k]} onChange={(e) => setF({ ...f, scopes: { ...f.scopes, [k]: e.target.checked } })} /> {k}</label>)}</div>
              <button className="primary" disabled={!t}>Create key</button>
              {secret && <div className="note ok"><p>Copy this key now. It is shown once; only its hash is stored.</p><div className="mono">{secret}</div></div>}
              <Status msg={msg} />
            </form>
          )}
          {!!keys.data?.keys?.length && (
            <table><thead><tr><th>Label</th><th>Treasury</th><th>Scopes</th><th>Last used</th><th></th></tr></thead>
              <tbody>{keys.data.keys.map((k: any) => <tr key={k.id}><td>{k.label}{k.revoked && <span className="pill bad" style={{ marginLeft: 6 }}>revoked</span>}</td><td><Addr a={k.treasury} /></td><td className="small">{k.scopes.join(', ')}</td><td className="small">{k.lastUsed ? when(k.lastUsed) : 'never'}</td>
                <td>{!k.revoked && <button className="danger" onClick={async () => { await api(`/v1/keys/${k.id}`, { method: 'DELETE' }); keys.reload(); }}>Revoke</button>}</td></tr>)}</tbody></table>
          )}
        </div>
      </div>
    </div>
  );
}

export function TradingPage() {
  const s = useSession();
  const p = useAsync(async () => (s ? api('/v1/paper') : null), [s?.token], 15000);
  const [f, setF] = useState({ symbol: 'ETH', side: 'buy', usd: '500' });
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <div className="stack">
      <h1>Paper trading</h1>
      <p className="lede">Practise with 10,000 paper dollars at live prices. Nothing here is real: no order reaches any exchange and no funds move. Agents can do the same through MCP.</p>
      <SignIn why="Sign in to keep a paper portfolio." />
      {s && p.data && (
        <div className="grid g2">
          <div className="card stack">
            <div className="row between"><h2 style={{ margin: 0 }}>Portfolio</h2><span className="pill warn">Simulated</span></div>
            <div className="grid g3">
              <div><div className="muted small">Equity</div><div className="big">${p.data.equity.toLocaleString()}</div></div>
              <div><div className="muted small">Cash</div><div className="big">${p.data.cash.toLocaleString()}</div></div>
              <div><div className="muted small">P&amp;L</div><div className="big" style={{ color: p.data.pnl >= 0 ? 'var(--ok)' : 'var(--bad)' }}>{p.data.pnl >= 0 ? '+' : ''}${p.data.pnl.toLocaleString()}</div></div>
            </div>
            <table><thead><tr><th>Asset</th><th>Qty</th><th>Avg</th><th>Price</th><th>P&amp;L</th></tr></thead>
              <tbody>{p.data.positions.map((x: any) => <tr key={x.symbol}><td>{x.symbol}</td><td>{x.qty.toFixed(6)}</td><td>${x.avg.toFixed(2)}</td><td>${x.price.toFixed(2)}</td><td>${x.pnl.toFixed(2)}</td></tr>)}</tbody></table>
            <button onClick={async () => { await api('/v1/paper/reset', { body: {} }); p.reload(); }}>Reset to 10,000</button>
          </div>
          <form className="card stack" onSubmit={async (e) => {
            e.preventDefault(); setMsg(null);
            try { const r = await api('/v1/paper/order', { body: { symbol: f.symbol, side: f.side, usd: Number(f.usd) } }); setMsg({ kind: 'ok', text: `Simulated ${r.side} of ${r.qty.toFixed(6)} ${r.symbol} at $${r.price.toFixed(2)}.` }); p.reload(); }
            catch (e2) { setMsg({ kind: 'bad', text: (e2 as Error).message }); }
          }}>
            <h2>Order</h2>
            <div className="grid g3">
              <div><label htmlFor="os">Asset</label><select id="os" value={f.symbol} onChange={(e) => setF({ ...f, symbol: e.target.value })}>{['ETH', 'BTC', 'SOL'].map((x) => <option key={x}>{x}</option>)}</select></div>
              <div><label htmlFor="od">Side</label><select id="od" value={f.side} onChange={(e) => setF({ ...f, side: e.target.value })}><option value="buy">Buy</option><option value="sell">Sell</option></select></div>
              <div><label htmlFor="ou">USD</label><input id="ou" value={f.usd} onChange={(e) => setF({ ...f, usd: e.target.value })} /></div>
            </div>
            <button className="primary">Place simulated order</button>
            <Status msg={msg} />
            <h3>History</h3>
            <table><tbody>{p.data.history.map((h: any, i: number) => <tr key={i}><td className="small">{when(h.ts)}</td><td>{h.side}</td><td>{h.qty.toFixed(6)} {h.symbol}</td><td>${h.price.toFixed(2)}</td></tr>)}</tbody></table>
          </form>
        </div>
      )}
    </div>
  );
}
