import { APP_NAME } from '../lib/config.ts';

export function Home({ go }: { go: (p: string) => void }) {
  return (
    <div className="stack">
      <h1 style={{ fontSize: '2.4rem', maxWidth: '20ch' }}>Your agent spends. You keep the keys.</h1>
      <p className="lede">{APP_NAME} gives an AI agent a bounded ETH allowance on Robinhood Chain. Withdrawals and limit changes need two signatures checked on chain: your wallet (ECDSA) and a post-quantum key (ML-DSA-44) that stays on your device.</p>
      <div className="row"><button className="primary" onClick={() => go('/app')}>Open Treasury+</button><button onClick={() => go('/security')}>Read the security model</button></div>
      <div className="grid g3" style={{ marginTop: 18 }}>
        {[
          ['Treasury+', 'An ETH treasury you deploy and own. No admin key, no upgrade path.'],
          ['Two signatures', 'Owner withdrawals and allowance changes need ECDSA and ML-DSA-44 together.'],
          ['Bounded agents', 'Per transaction, per period and lifetime caps, an expiry and 1 to 8 recipients.'],
          ['Guard', 'Simulates a planned spend and applies your policy before the agent sends it.'],
          ['Sentinel', 'Watches activity, raises incidents and holds an emergency stop for the gateway.'],
          ['MCP', 'One URL and a scoped key for your agent. The server never signs.'],
        ].map(([t, d]) => <div className="card" key={t}><h3>{t}</h3><p className="small muted" style={{ margin: 0 }}>{d}</p></div>)}
      </div>
    </div>
  );
}

export function Security() {
  return (
    <div className="stack" style={{ maxWidth: 780 }}>
      <h1>Security model</h1>
      <p className="lede">What is enforced on chain, what is only advisory, and what can go wrong.</p>
      <div className="card stack">
        <h2>Enforced by the contract</h2>
        <ul>
          <li>Withdraw, set allowance, set guardian and unfreeze need an EIP-712 signature from the owner wallet and an ML-DSA-44 signature from the treasury key, both bound to the chain, the treasury, the operation, its parameters, a nonce and a 10-minute deadline.</li>
          <li>An agent spends with its own wallet only, inside the signed limits: per transaction, per period, lifetime, expiry and 1 to 8 allowed recipients.</li>
          <li>The owner can revoke an allowance or freeze with one transaction. A guardian can only freeze.</li>
          <li>No admin, no upgrade, no delegatecall and no way for anyone else to move funds. Deposits are capped per treasury.</li>
        </ul>
      </div>
      <div className="card stack">
        <h2>Advisory only</h2>
        <ul>
          <li>Guard checks a spend before it is sent. An agent that calls the contract directly skips Guard; only the on-chain limits bind it.</li>
          <li>Sentinel watches while the service is running. It finds a spend that skipped Guard only after it is mined. Its emergency stop does not freeze funds; use Freeze for that.</li>
          <li>Paper trading is simulated. No order reaches an exchange.</li>
        </ul>
      </div>
      <div className="card stack">
        <h2>Risks</h2>
        <ul>
          <li>The contracts, the ML-DSA-44 verifier and the post-quantum library are experimental and have not been independently audited. A verifier bug could accept a forged post-quantum signature or refuse a valid one. The wallet signature is still required.</li>
          <li>Losing either owner key (your wallet, or the post-quantum key backup and its password) can lock the funds for good.</li>
          <li>An agent key can spend inside its allowance until the allowance is revoked, frozen or expires.</li>
          <li>The contracts cannot be changed after deployment. A defect cannot be patched in place.</li>
          <li>The deposit cap limits normal deposits, not total loss. ETH force-sent to a treasury can go above it.</li>
        </ul>
        <p className="small muted">Built on the open-source QYRON contracts and crypto library (MIT). Use only amounts you can afford to lose.</p>
      </div>
    </div>
  );
}
