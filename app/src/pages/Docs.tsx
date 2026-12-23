import { useEffect, type ReactNode } from 'react';
import { api } from '../lib/api.ts';
import { API, CHAIN_ID, RPC, EXPLORER, ETH_CAP_LABEL, addrUrl } from '../lib/config.ts';
import { useAsync } from '../ui.tsx';

type Cfg = { factory: string; verifier: string; registry: string; helper: string; tools: { name: string; scope: string; description: string }[] };

const Code = ({ children }: { children: string }) => <pre className="doc-code"><code>{children}</code></pre>;
const Sec = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => (
  <section id={id} className="doc-sec"><h2><a href={`#${id}`}>{title}</a></h2>{children}</section>
);

const TOC: [string, string][] = [
  ['overview', 'Overview'], ['quickstart', 'Quick start'], ['treasury', 'Treasury+'], ['allowances', 'Agent allowances'],
  ['authorization', 'Two signatures'], ['backup', 'Your post-quantum key'], ['agents', 'Spending as an agent'],
  ['guard', 'Guard'], ['sentinel', 'Sentinel'], ['radar', 'Radar'], ['mcp', 'MCP for agents'], ['paper', 'Paper trading'],
  ['api', 'Gateway API'], ['contracts', 'Contracts'], ['security', 'Security and limits'], ['faq', 'FAQ'],
];

export function DocsPage() {
  const cfg = useAsync<Cfg>(() => api('/v1/config', { auth: false }), []);
  const c = cfg.data;
  useEffect(() => { if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, [c]);
  const F = c?.factory ?? '<factory>';
  return (
    <div className="doc">
      <aside className="doc-toc" aria-label="Contents">
        <div className="muted small" style={{ marginBottom: 8 }}>Documentation</div>
        {TOC.map(([id, t]) => <a key={id} href={`#${id}`}>{t}</a>)}
      </aside>
      <article className="doc-body">
        <h1>Vaury documentation</h1>
        <p className="lede">How Treasury+ works, how to give an agent bounded access to ETH, and how to connect it. Network: {CHAIN_ID === 4663 ? 'Robinhood Chain mainnet' : 'local test chain'} (chain ID {CHAIN_ID}).</p>

        <Sec id="overview" title="Overview">
          <p>Vaury is an ETH treasury for AI agents on Robinhood Chain. You own the treasury. An agent gets a permission to spend from it, with limits written into the contract. Your owner actions need two signatures: your wallet (ECDSA) and a post-quantum key (ML-DSA-44) that stays in your browser.</p>
          <table className="doc-table"><thead><tr><th>Part</th><th>Where it runs</th><th>What it can do</th></tr></thead><tbody>
            <tr><td>Treasury+ contract</td><td>On chain</td><td>Holds the ETH and enforces every limit. The only thing that binds an agent.</td></tr>
            <tr><td>Web app</td><td>Your browser</td><td>Creates keys, signs owner actions, sends your transactions. Keys never leave the tab.</td></tr>
            <tr><td>Guard, Sentinel, Radar</td><td>Vaury gateway</td><td>Checks, watches and indexes. Advisory: cannot move or block funds.</td></tr>
            <tr><td>MCP</td><td>Vaury gateway</td><td>Lets an agent read its treasury and get unsigned spends. Never signs.</td></tr>
          </tbody></table>
        </Sec>

        <Sec id="quickstart" title="Quick start">
          <ol>
            <li>Open <a href="/app">Treasury+</a> and connect your wallet.</li>
            <li>Press <b>Create treasury</b>. Choose a backup password (12+ characters), download the encrypted key file, then confirm one transaction.</li>
            <li>Deposit ETH from the owner wallet. The cap is {ETH_CAP_LABEL} per treasury.</li>
            <li>Under <b>Allowances</b>, enter your agent's wallet address, its limits and 1 to 8 recipients, then sign with your wallet. The post-quantum key signs in the tab.</li>
            <li>Give your agent an <a href="/mcp">MCP key</a>, or let it call <code>agentSpend</code> directly.</li>
          </ol>
        </Sec>

        <Sec id="treasury" title="Treasury+">
          <p>Each treasury is its own contract, created by you through the factory. There is no shared pool, no admin key and no upgrade path. It holds native ETH only.</p>
          <table className="doc-table"><thead><tr><th>Action</th><th>Who</th><th>Needs</th></tr></thead><tbody>
            <tr><td>Deposit</td><td>Owner</td><td>A normal transaction. Plain transfers to the treasury are refused.</td></tr>
            <tr><td>Withdraw</td><td>Owner</td><td>Wallet signature + post-quantum signature</td></tr>
            <tr><td>Set or change an allowance</td><td>Owner</td><td>Wallet signature + post-quantum signature</td></tr>
            <tr><td>Set the guardian</td><td>Owner</td><td>Wallet signature + post-quantum signature</td></tr>
            <tr><td>Unfreeze</td><td>Owner</td><td>Wallet signature + post-quantum signature</td></tr>
            <tr><td>Revoke an allowance</td><td>Owner</td><td>A normal transaction. Permanent.</td></tr>
            <tr><td>Freeze</td><td>Owner or guardian</td><td>A normal transaction. Blocks every agent spend.</td></tr>
            <tr><td>Agent spend</td><td>The agent</td><td>A normal transaction from the agent wallet, inside the allowance</td></tr>
          </tbody></table>
          <p>The guardian is an optional second wallet that can only freeze. Use one you keep somewhere other than the owner wallet.</p>
        </Sec>

        <Sec id="allowances" title="Agent allowances">
          <p>An allowance names one agent wallet and its limits. Every spend must fit all of them:</p>
          <ul>
            <li><b>Per transaction:</b> the most one call can send.</li>
            <li><b>Per period:</b> the most it can send in a rolling period (up to 365 days). The period restarts on the first spend after it ends.</li>
            <li><b>Lifetime:</b> the most it can ever send. Must be at least the period cap, which must be at least the per-transaction cap.</li>
            <li><b>Expiry:</b> after this time the allowance stops. At most 365 days ahead; renewing needs both signatures.</li>
            <li><b>Recipients:</b> 1 to 8 addresses the agent may pay. Nothing else.</li>
          </ul>
          <p>You can change an allowance's limits later with both signatures; the agent and spent totals stay. Revoking is permanent, so an old signed change cannot bring a revoked allowance back. <code>spendable(id)</code> shows the most the agent can send right now.</p>
        </Sec>

        <Sec id="authorization" title="Two signatures">
          <p>Every dual-signed action is bound to the chain, the treasury, the operation, its exact parameters, the treasury's next nonce and a deadline (the app uses 10 minutes). The contract checks:</p>
          <ol>
            <li>an EIP-712 signature from the owner wallet, domain <code>"VAURY Treasury+"</code> version <code>"2"</code>, verifying contract = the treasury;</li>
            <li>an ML-DSA-44 (FIPS 204) signature over a fixed 192-byte message: tag <code>VAURY.TreasuryPlus.PQAuth</code>, version 2, operation, chain ID, treasury and the EIP-712 struct hash. It is verified on chain against the key registered when the treasury was made.</li>
          </ol>
          <p>The nonce is shared by all dual-signed actions, so a signature can be used once. Operation codes: withdraw 1, set allowance 2, set guardian 3, unfreeze 5.</p>
        </Sec>

        <Sec id="backup" title="Your post-quantum key">
          <p>The key is a 32-byte ML-DSA-44 seed made in your browser. It is stored only as an encrypted backup (Argon2id, 64 MiB, then AES-256-GCM) in this browser, and as the file you download. To sign, you unlock it with the password; it stays in memory in that tab and is wiped after 15 idle minutes.</p>
          <ul>
            <li>Keep the backup file and its password. Without them, or without your wallet, funds can stay locked.</li>
            <li>On a new device, open the treasury, choose <b>Import and unlock</b> and pick the file.</li>
            <li>Vaury never receives the key or the password.</li>
          </ul>
        </Sec>

        <Sec id="agents" title="Spending as an agent">
          <p>An agent is any wallet named in an allowance. It calls the treasury directly:</p>
          <Code>{`cast send <treasury> "agentSpend(uint256,address,uint256)" <allowanceId> <recipient> <amountWei> \\
  --rpc-url ${CHAIN_ID === 4663 ? 'https://rpc.mainnet.chain.robinhood.com' : RPC} --account <agent-keystore>`}</Code>
          <p>Check first with <code>spendable(allowanceId)</code> and the recipient list. A call outside the limits reverts and nothing is sent. Size each allowance for the case where the agent key leaks.</p>
          <Code>{`cast call <treasury> "spendable(uint256)(uint256)" 0
cast call <treasury> "getAllowance(uint256)" 0
cast call ${F} "isTreasury(address)(bool)" <treasury>`}</Code>
          <p>Only trust a treasury for which <code>isTreasury</code> returns true on the factory above.</p>
        </Sec>

        <Sec id="guard" title="Guard">
          <p>Guard checks a planned spend before it is sent. It simulates the exact <code>agentSpend</code> call from the agent's address against the latest block, then applies the owner's policy:</p>
          <ul>
            <li>largest share of the treasury balance per spend;</li>
            <li>blocked recipients, recipient labels, and "labeled recipients only";</li>
            <li>allowed hours (UTC) and the most spends per hour.</li>
          </ul>
          <p>The answer is <code>allow</code>, <code>warn</code> or <code>deny</code> with reasons. Guard is advisory: an agent that calls the contract directly skips it. Use it from the <a href="/guard">Guard page</a>, the API or MCP.</p>
        </Sec>

        <Sec id="sentinel" title="Sentinel">
          <p>Sentinel reads every treasury event while the service runs and records incidents: large spends, bursts of spends, guardian changes, freezes, and spends that were not checked by Guard in the 15 minutes before (found after they are mined). It can send alerts to a Telegram chat.</p>
          <p>The <b>emergency stop</b> can be turned on by the owner or guardian. While it is on, Guard denies everything and MCP refuses to prepare spends. It does not freeze funds; freeze the treasury for that. Only the owner can clear it (<b>Recover</b>). Rules and the stop are on the <a href="/sentinel">Sentinel page</a>.</p>
        </Sec>

        <Sec id="radar" title="Radar">
          <p>Radar indexes the factory and every treasury it created: deposits, withdrawals, allowance changes, agent spends, freezes and guardian changes. The <a href="/radar">Radar page</a> and the treasury Activity tab read from it. Everything it shows is public chain data.</p>
        </Sec>

        <Sec id="mcp" title="MCP for agents">
          <p>Create a key on the <a href="/mcp">MCP page</a> while signed in with the owner wallet. A key belongs to one treasury, optionally one allowance, and has scopes: <code>read</code>, <code>guard</code>, <code>prepare</code>, <code>paper</code>. Only a SHA-256 hash of the key is stored; it is shown once.</p>
          <Code>{`{
  "mcpServers": {
    "vaury": {
      "url": "${API}/mcp",
      "headers": { "Authorization": "Bearer vry_..." }
    }
  }
}`}</Code>
          <table className="doc-table"><thead><tr><th>Tool</th><th>Scope</th><th>What it does</th></tr></thead><tbody>
            {(c?.tools ?? []).map((t) => <tr key={t.name}><td><code>{t.name}</code></td><td>{t.scope}</td><td>{t.description}</td></tr>)}
          </tbody></table>
          <p><code>prepare_agent_spend</code> runs Guard and, unless it says deny, returns <code>{'{ chainId, to, data, value }'}</code>. The agent signs and sends that with its own wallet. Every tool call is written to the owner's audit log.</p>
        </Sec>

        <Sec id="paper" title="Paper trading">
          <p>Practise with 10,000 paper dollars at live public prices for ETH, BTC and SOL, with a 0.1% simulated fee. Each wallet and each API key has its own paper account. No order reaches any exchange and no funds move.</p>
        </Sec>

        <Sec id="api" title="Gateway API">
          <p>Base URL <code>{API}</code>. Owner endpoints need a session: request a message with <code>POST /v1/auth/nonce</code>, sign it with the wallet (free, no transaction), send it to <code>POST /v1/auth/verify</code>, then pass <code>Authorization: Session &lt;token&gt;</code>.</p>
          <table className="doc-table"><thead><tr><th>Endpoint</th><th>Auth</th><th>Purpose</th></tr></thead><tbody>
            {[
              ['GET /v1/config', '-', 'Chain, contract addresses, MCP tools'],
              ['GET /v1/treasury/:address', '-', 'Balance, guardian, frozen state, allowances'],
              ['GET /v1/treasury/:address/events', '-', 'Indexed events, newest first'],
              ['GET /v1/radar/stats', '-', 'Totals and latest activity'],
              ['GET /v1/radar/owner/:owner', '-', 'Treasuries of an owner'],
              ['POST /v1/guard/evaluate', '-', '{ treasury, allowanceId, recipient, amountWei } → verdict'],
              ['PUT /v1/guard/:address/policy', 'owner', 'Set the Guard policy'],
              ['GET /v1/sentinel/:address', '-', 'Incidents, rules, emergency stop'],
              ['PUT /v1/sentinel/:address/rules', 'owner', 'Set watch rules'],
              ['POST /v1/sentinel/:address/stop', 'owner or guardian', 'Turn on the emergency stop'],
              ['POST /v1/sentinel/:address/recover', 'owner', 'Clear the emergency stop'],
              ['GET, POST /v1/keys · DELETE /v1/keys/:id', 'owner', 'List, create, revoke MCP keys'],
              ['GET /v1/audit/:address', 'owner', 'Audit log of gateway actions'],
              ['POST /mcp', 'API key', 'MCP JSON-RPC'],
            ].map(([e, a, p]) => <tr key={e}><td><code>{e}</code></td><td>{a}</td><td>{p}</td></tr>)}
          </tbody></table>
        </Sec>

        <Sec id="contracts" title="Contracts">
          <table className="doc-table"><thead><tr><th>Contract</th><th>Address</th></tr></thead><tbody>
            {c && ([['Treasury+ Factory', c.factory], ['ML-DSA-44 Verifier', c.verifier], ['Key Registry', c.registry], ['Keccak Helper', c.helper]] as const).map(([n, a]) => (
              <tr key={n}><td>{n}</td><td>{EXPLORER ? <a className="mono" href={addrUrl(a)} target="_blank" rel="noreferrer">{a}</a> : <span className="mono">{a}</span>}</td></tr>
            ))}
          </tbody></table>
          <p>The contracts are a fork of the open-source QYRON contracts (MIT), with the Fireblocks ML-DSA-44 verifier (MIT). Solidity 0.8.30, EVM Osaka. 158 contract tests and 198 library tests pass, including NIST ML-DSA test vectors.</p>
        </Sec>

        <Sec id="security" title="Security and limits">
          <ul>
            <li>Experimental and not independently audited: the contracts, the ML-DSA-44 verifier and the post-quantum library. A verifier bug could accept a forged post-quantum signature or refuse a valid one; the wallet signature is still required.</li>
            <li>Deposit cap {ETH_CAP_LABEL} per treasury. It limits normal deposits, not total loss; ETH force-sent to a treasury can go above it.</li>
            <li>Losing either owner key can lock the funds for good.</li>
            <li>An agent key can spend inside its allowance until it is revoked, frozen or expires.</li>
            <li>The contracts cannot be changed. A defect cannot be patched in place.</li>
            <li>Guard, Sentinel and Radar may be offline at times. Nothing on chain depends on them.</li>
          </ul>
          <p>More in the <a href="/security">security model</a>.</p>
        </Sec>

        <Sec id="faq" title="FAQ">
          <h3>Can Vaury move my funds?</h3><p>No. There is no admin key. Only the owner (with both signatures) or an agent inside its allowance can move ETH.</p>
          <h3>What if my agent goes rogue?</h3><p>It can only spend what is left in its allowance, to its listed recipients. Freeze the treasury or revoke the allowance to stop it at once.</p>
          <h3>I lost my backup file.</h3><p>If this browser still holds the key, open the treasury, unlock it and press <b>Download backup</b> to save a new copy. The file is encrypted with the same password. If neither the file nor this browser has the key, owner actions are no longer possible, so keep a copy somewhere safe.</p>
          <h3>Why "post-quantum"?</h3><p>ML-DSA-44 is a signature scheme designed to resist quantum computers. Requiring it next to ECDSA means a broken wallet key alone is not enough to withdraw.</p>
          <h3>Does the agent need ML-DSA?</h3><p>No. Agents spend with an ordinary wallet key, inside limits the owner signed with both keys.</p>
        </Sec>
      </article>
    </div>
  );
}
