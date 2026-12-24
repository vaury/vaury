import { useEffect, useMemo, useState } from 'react';
import { OldMastersPreloader } from './OldMasters.tsx';
import { API, CHAIN_ID, EXPLORER, TOKEN_CA, ETH_CAP_LABEL, addrUrl } from '../lib/config.ts';
import { api } from '../lib/api.ts';
import { useAsync } from '../ui.tsx';
import { Social } from './Social.tsx';
import './landing.css';

const S = '/statues/';

// Smoky cloud textures (generated grayscale noise, see public/statues/clouds-*.webp).
const clouds = (n: number) => `url(/statues/clouds-${(n % 3) + 1}.webp)`;

const Orn = () => (
  <div className="vl-orn" aria-hidden="true">
    <i />
    <svg viewBox="0 0 34 10"><circle cx="4" cy="5" r="2" fill="currentColor" /><path d="M17 0L22 5L17 10L12 5Z" fill="none" stroke="currentColor" /><circle cx="30" cy="5" r="2" fill="currentColor" /></svg>
  </div>
);
const Star = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0C12.6 6.8 17.2 11.4 24 12C17.2 12.6 12.6 17.2 12 24C11.4 17.2 6.8 12.6 0 12C6.8 11.4 11.4 6.8 12 0Z" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>;

export function Landing({ go }: { go: (p: string) => void }) {
  const seen = useMemo(() => { const v = sessionStorage.getItem('vaury.intro'); sessionStorage.setItem('vaury.intro', '1'); return !!v; }, []);
  const [ready, setReady] = useState(seen);
  // Lock the page while the intro plays; it unlocks when the preloader reports the landing is up.
  useEffect(() => {
    if (ready) return;
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    scrollTo(0, 0);
    const html = document.documentElement, body = document.body;
    const prev = [html.style.overflow, body.style.overflow, body.style.touchAction];
    html.style.overflow = 'hidden'; body.style.overflow = 'hidden'; body.style.touchAction = 'none';
    const block = (e: Event) => e.preventDefault();
    const keys = (e: KeyboardEvent) => { if ([' ', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) e.preventDefault(); };
    addEventListener('wheel', block, { passive: false });
    addEventListener('touchmove', block, { passive: false });
    addEventListener('keydown', keys);
    const failsafe = setTimeout(() => setReady(true), 15000);
    return () => {
      [html.style.overflow, body.style.overflow, body.style.touchAction] = prev;
      removeEventListener('wheel', block); removeEventListener('touchmove', block); removeEventListener('keydown', keys);
      clearTimeout(failsafe);
    };
  }, [ready]);
  const link = (p: string) => (e: React.MouseEvent) => { e.preventDefault(); go(p); };
  const mcpUrl = `${API}/mcp`;
  const cfg = useAsync<any>(() => api('/v1/config', { auth: false }), []);
  const site = useAsync<any>(() => api('/v1/site', { auth: false }), []);
  const ca: string = site.data?.tokenCa || TOKEN_CA;
  const sx = site.data?.xUrl as string | undefined, sg = site.data?.githubUrl as string | undefined;
  const [copied, setCopied] = useState(false);
  const contracts: [string, string, string][] = cfg.data ? [
    ['Treasury+ Factory', cfg.data.factory, 'Creates each treasury and checks the key proof'],
    ['ML-DSA-44 Verifier', cfg.data.verifier, 'Checks the post-quantum signature on chain'],
    ['Key Registry', cfg.data.registry, 'Stores each public key once, by its fingerprint'],
    ['Keccak Helper', cfg.data.helper, 'Pinned hashing core the verifier uses'],
  ] : [];
  return (
    <div className="vl">
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <filter id="vl-duo" colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values="0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0" />
          <feComponentTransfer>
            <feFuncR type="table" tableValues="0.102 0.941" />
            <feFuncG type="table" tableValues="0.027 0.690" />
            <feFuncB type="table" tableValues="0.024 0.561" />
          </feComponentTransfer>
        </filter>
      </svg>
      <OldMastersPreloader
        skipIntro={seen}
        tone="carmine"
        durationMs={2200}
        minLoadMs={1400}
        wordmark="Vaury"
        face="didone"
        brand={<img src="/icon-512.png" alt="VAURY" width={40} height={40} style={{ display: "block", borderRadius: 9 }} /> as any}
        eyebrow="Treasury+ · Robinhood Chain"
        tagline="Your agent spends. You keep the keys."
        navEnd={<Social x={sx} github={sg} />}
        nav={[{ label: 'Treasury+', href: '/app' }, { label: 'Docs', href: '/docs' }, { label: 'Security', href: '/security' }, { label: 'MCP', href: '/mcp' }]}
        labels={['ECDSA', 'ML-DSA-44']}
        asides={[
          { title: 'The treasury', text: 'An ETH treasury you deploy and own. No admin key, no upgrade path, nobody else can move it.' },
          { title: 'The agent', text: 'Your agent spends with its own key, inside limits you sign. Nothing more, until you say so.' },
        ]}
        annotations={[{ x: 31, y: 44, label: 'ECDSA' }, { x: 64, y: 34, label: 'ML-DSA-44' }, { x: 47, y: 58, label: '0.0010 ETH' }]}
        plate="Pl. IX"
        loadingLabel="Sealing"
        cta={{ label: 'Open Treasury+', href: '/app' }}
        copyExtra={
          <div className="vl-heroca">
            <span className="k">$VAURY</span>
            {ca ? (
              <button type="button" className="ca" onClick={() => { navigator.clipboard?.writeText(ca); setCopied(true); setTimeout(() => setCopied(false), 1500); }} title="Copy contract address">
                {copied ? 'Copied' : `${ca.slice(0, 6)}…${ca.slice(-4)}`}
              </button>
            ) : <span className="ca off">CA coming soon</span>}
            {ca && site.data?.buyUrl && <a className="ca buy" href={site.data.buyUrl} target="_blank" rel="noopener noreferrer">Buy on Pons</a>}
          </div> as any
        }
        onEnter={() => go('/app')}
        onLoaded={() => setReady(true)}
        figures={[
          { src: S + 'apollo.webp', alt: 'The Apollo Belvedere', x: 57, y: 100, h: 84, depth: 1 },
          { src: S + 'hercules.webp', alt: 'A marble Hercules', x: 23, y: 103, h: 90, depth: 1.25 },
          { src: S + 'flowers.webp', alt: 'A marble figure holding flowers', x: 88, y: 100, h: 100, depth: 0.75, flip: true, phone: false },
        ]}
        backdrop={S + 'david.webp'}
        height="100svh"
      />

      <div className="vl-seal">
        <span className="k">$VAURY</span>
        {ca ? (
          <button type="button" className="ca" onClick={() => { navigator.clipboard?.writeText(ca); setCopied(true); setTimeout(() => setCopied(false), 1500); }} title="Copy contract address">
            {copied ? 'Copied' : `${ca.slice(0, 6)}…${ca.slice(-4)}`}
          </button>
        ) : <span className="ca off">CA coming soon</span>}
        {ca && site.data?.buyUrl && <a className="ca buy" href={site.data.buyUrl} target="_blank" rel="noopener noreferrer">Buy on Pons</a>}
        <span className="sep" aria-hidden="true" />
        <span className="k">Experimental · unaudited</span>
        <Social x={sx} github={sg} />
      </div>

      <section className="vl-sky" style={{ ['--clouds' as any]: clouds(3), ['--fx' as any]: '50%' }}>
        <div className="vl-sec">
          <div style={{ textAlign: 'center' }}>
            <h2 className="vl-title">Why Vaury</h2>
            <p className="vl-lead">An agent that pays for things needs a wallet. Hand it yours, and one bad prompt, one bug or one leaked key can empty it.</p>
          </div>
          <div className="vl-why">
            <div><span className="n">The problem</span><p>Today an agent either holds a full wallet, or it cannot pay at all. There is nothing in between that the chain itself enforces.</p></div>
            <div><span className="n">The fix</span><p>Your ETH sits in a treasury you own. The agent gets a permission with hard limits. The contract refuses every payment outside them, whatever the agent tries.</p></div>
            <div><span className="n">An example</span>
              <ul className="vl-example">
                <li>up to <b>0.0001 ETH</b> per payment</li>
                <li>up to <b>0.0003 ETH</b> a day</li>
                <li>up to <b>0.0005 ETH</b> in total</li>
                <li>only to <b>2 addresses</b> you chose</li>
                <li>for <b>7 days</b>, then it stops</li>
              </ul>
            </div>
          </div>
          <p className="vl-analogy">Think of it as a debit card for your agent: you set the limit, the contract holds the line, and you can cancel it at any moment.</p>
        </div>
      </section>

      <section className="vl-sky" style={{ ['--clouds' as any]: clouds(7), ['--fx' as any]: '72%' }}>
        <div className="vl-sec vl-split">
          <div className="vl-copy">
            <h2 className="vl-title">Defining the Treasury</h2>
            <Orn />
            <p>Vaury Treasury+ is a small contract on Robinhood Chain that holds ETH for an AI agent. You create it from your wallet, you deposit into it, and you decide exactly what the agent may spend.</p>
            <p>The agent never holds your keys. It holds a permission: an amount, a period, a list of recipients and a date it ends. The contract refuses everything outside it.</p>
            <p className="mute">Each treasury is deployed by its owner through the factory. There is no shared pool and no admin key.</p>
          </div>
          <div className="vl-fig"><div className="vl-rays" /><img src={S + 'apollo.webp'} alt="The Apollo Belvedere" loading="lazy" /></div>
        </div>
      </section>

      <section className="vl-sky" style={{ ['--clouds' as any]: clouds(19), ['--fx' as any]: '30%' }}>
        <div className="vl-sec vl-split rev">
          <div className="vl-copy">
            <h2 className="vl-title">Two Signatures, One Authorization</h2>
            <Orn />
            <p>Your wallet signs with ECDSA. A second key, ML-DSA-44 from FIPS 204, signs the same action in your browser. The contract checks both before it moves anything.</p>
            <ul className="vl-list">
              <li><Star /><span><b>Withdraw.</b> Funds leave only with both owner signatures.</span></li>
              <li><Star /><span><b>Set an allowance.</b> Every limit you give an agent is signed twice.</span></li>
              <li><Star /><span><b>Set a guardian.</b> A second wallet that can only freeze.</span></li>
              <li><Star /><span><b>Unfreeze.</b> Only the owner, only with both keys.</span></li>
            </ul>
            <p style={{ marginTop: 18 }}>So a stolen wallet is not enough. To take your ETH, someone would also need your post-quantum key, which is made in your browser and never leaves your device.</p>
          </div>
          <div className="vl-fig"><div className="vl-rays" /><img src={S + 'hercules.webp'} alt="Marble Hercules" loading="lazy" /></div>
        </div>
      </section>

      <section className="vl-sky" style={{ ['--clouds' as any]: clouds(31), ['--fx' as any]: '50%' }}>
        <div className="vl-sec vl-center">
          <div><h2 className="vl-title">The Bounded Agent</h2></div>
          <div className="vl-stage">
            <p className="side">An agent spends with its own wallet, one call at a time. Each call must fit the per-transaction cap, the period cap and the lifetime cap you signed.</p>
            <div className="vl-fig"><div className="vl-arch" /><img src={S + 'david.webp'} alt="Marble David" loading="lazy" /></div>
            <p className="side r">It can only pay up to eight addresses you listed, and only until the expiry. Revoke it or freeze the treasury and it stops at once.</p>
          </div>
        </div>
      </section>

      <section className="vl-sky" style={{ ['--clouds' as any]: clouds(37), ['--fx' as any]: '50%' }}>
        <div className="vl-sec">
          <div><h2 className="vl-title">From Capital to Permission</h2><Orn /></div>
          <ol className="vl-steps">
            <li><span className="n">I</span><h3>Create your treasury</h3><p>Connect your wallet. A post-quantum key is made in your browser and saved as an encrypted backup you download.</p></li>
            <li><span className="n">II</span><h3>Deposit capital</h3><p>Native ETH only, up to the deposit cap of {ETH_CAP_LABEL} per treasury.</p></li>
            <li><span className="n">III</span><h3>Authorize an agent</h3><p>Sign its limits with both keys: per transaction, per period, lifetime, recipients and expiry.</p></li>
            <li><span className="n">IV</span><h3>Monitor and manage</h3><p>Watch activity, revoke the allowance, freeze spending or withdraw with both signatures.</p></li>
          </ol>
        </div>
      </section>

      <section className="vl-sky" style={{ ['--clouds' as any]: clouds(43), ['--fx' as any]: '75%' }}>
        <div className="vl-sec vl-split">
          <div className="vl-copy">
            <h2 className="vl-title">Guard, Sentinel, Radar</h2>
            <Orn />
            <ul className="vl-list">
              <li><Star /><span><b>Guard</b> simulates a planned spend on chain and applies your policy before the agent sends it.</span></li>
              <li><Star /><span><b>Sentinel</b> watches every treasury event, flags spends that skipped Guard and holds an emergency stop.</span></li>
              <li><Star /><span><b>Radar</b> shows the public activity of every treasury the factory made.</span></li>
              <li><Star /><span><b>Paper trading</b> lets you and your agent practise at live prices. Simulated only: no order reaches an exchange.</span></li>
            </ul>
            <p className="mute" style={{ marginTop: 18 }}>These run off chain and are advisory. Only the contract limits bind an agent; to stop it on chain, freeze the treasury.</p>
          </div>
          <div className="vl-fig"><div className="vl-rays" /><img src={S + 'flowers.webp'} alt="Marble figure holding flowers" loading="lazy" /></div>
        </div>
      </section>

      <section className="vl-sky" style={{ ['--clouds' as any]: clouds(57), ['--fx' as any]: '35%' }}>
        <div className="vl-sec vl-split rev">
          <div className="vl-copy">
            <h2 className="vl-title">Connect Your Agent</h2>
            <Orn />
            <p>One MCP URL and a key scoped to one treasury. Your agent reads the treasury, asks Guard, and receives an unsigned spend that it signs with its own wallet. The server never signs anything.</p>
            <pre className="vl-snip">{`{
  "mcpServers": {
    "vaury": {
      "url": "${mcpUrl}",
      "headers": { "Authorization": "Bearer vry_..." }
    }
  }
}`}</pre>
            <a className="vl-btn" href="/mcp" onClick={link('/mcp')}>Create a key</a>
          </div>
          <div className="vl-fig"><div className="vl-rays" /><img src={S + 'hercules.webp'} alt="" loading="lazy" style={{ transform: 'scaleX(-1)' }} /></div>
        </div>
      </section>

      <section className="vl-sky" style={{ ['--clouds' as any]: clouds(61), ['--fx' as any]: '60%' }}>
        <div className="vl-sec">
          <div><h2 className="vl-title">Verify It On Chain</h2><Orn /></div>
          <div className="vl-contracts">
            {contracts.map(([name, addr, what]) => (
              <div key={name} className="row">
                <div><b>{name}</b><span>{what}</span></div>
                {EXPLORER ? <a className="mono" href={addrUrl(addr) + '?tab=contract'} target="_blank" rel="noreferrer">{addr}</a> : <span className="mono">{addr}</span>}
              </div>
            ))}
            {!contracts.length && <p className="mute">{cfg.error ? 'The contracts are being deployed. Addresses appear here once they are live.' : 'Loading contract addresses…'}</p>}
          </div>
          <p className="mute vl-note">Anyone can read these contracts on the explorer. A verified source is not an audit.</p>
        </div>
      </section>

      <section className="vl-sky" style={{ ['--clouds' as any]: clouds(67), ['--fx' as any]: '40%' }}>
        <div className="vl-sec vl-split">
          <div className="vl-copy">
            <h2 className="vl-title">Live on Robinhood Chain</h2>
            <Orn />
            <dl className="vl-facts">
              <dt>Network</dt><dd>{CHAIN_ID === 4663 ? 'Robinhood Chain mainnet' : 'Local test chain'}</dd>
              <dt>Chain ID</dt><dd>{CHAIN_ID}</dd>
              <dt>Asset</dt><dd>Native ETH</dd>
              <dt>Deposit cap</dt><dd>{ETH_CAP_LABEL} per treasury</dd>
            </dl>
          </div>
          <div className="vl-copy">
            <h3 className="vl-sub">Before you deposit</h3>
            <ul className="vl-list small">
              <li><Star /><span>The contracts, the ML-DSA-44 verifier and the post-quantum library have not been independently audited.</span></li>
              <li><Star /><span>Losing either owner key, your wallet or the key backup and its password, can lock the funds for good.</span></li>
              <li><Star /><span>An agent key can spend inside its allowance until it is revoked, frozen or expires. Freezing is a manual on-chain action.</span></li>
              <li><Star /><span>The contracts cannot be changed. A defect cannot be patched in place. Use only amounts you can afford to lose.</span></li>
            </ul>
          </div>
        </div>
      </section>

      <section className="vl-sky" style={{ ['--clouds' as any]: clouds(73), ['--fx' as any]: '50%' }}>
        <div className="vl-sec">
          <div><h2 className="vl-title">Questions</h2><Orn /></div>
          <dl className="vl-faq">
            <div><dt>What if my agent goes rogue?</dt><dd>It can only spend what is left of its allowance, and only to the addresses you listed. Freeze the treasury or revoke the allowance and it stops at once.</dd></div>
            <div><dt>What if my wallet is stolen?</dt><dd>The thief still cannot withdraw or change any limit: those need your post-quantum key too. Freeze the treasury, then move the funds with both keys.</dd></div>
            <div><dt>Can Vaury move my funds?</dt><dd>No. There is no admin key and no upgrade. Only you, with both signatures, or your agent, inside its limits, can move ETH.</dd></div>
            <div><dt>What does it cost?</dt><dd>Vaury takes no fee. You pay Robinhood Chain gas. Creating a treasury costs more than a transfer because your key is stored on chain.</dd></div>
          </dl>
          <p className="vl-note">More answers in the <a href="/docs#faq" onClick={link('/docs')}>documentation</a>.</p>
        </div>
      </section>

      <section className="vl-sky" style={{ ['--clouds' as any]: clouds(71), ['--fx' as any]: '50%' }}>
        <div className="vl-sec vl-end">
          <h2 className="vl-title">Keep the Keys</h2>
          <p style={{ color: "#f1dcc8", maxWidth: '52ch', margin: '0 auto 18px' }}>Give your agent capital without giving it your wallet. Experimental and unaudited: deposits are capped, so start small.</p>
          <div><a className="vl-btn" href="/app" onClick={link('/app')}>Open Treasury+</a><a className="vl-btn ghost" href="/security" onClick={link('/security')}>Security model</a></div>
          <div style={{ marginTop: 28 }}><Social className="big" x={sx} github={sg} /></div>
        </div>
      </section>

      <footer className="vl-foot">
        <span className="vl-footbrand"><img src="/icon-512.png" alt="" width={22} height={22} />Vaury · Chain {CHAIN_ID}{CHAIN_ID !== 4663 ? ' (local test chain)' : ''} · Built on the MIT QYRON contracts</span>
        <nav>
          <Social x={sx} github={sg} />
          <a href="/app" onClick={link('/app')}>Treasury+</a><a href="/guard" onClick={link('/guard')}>Guard</a><a href="/sentinel" onClick={link('/sentinel')}>Sentinel</a>
          <a href="/radar" onClick={link('/radar')}>Radar</a><a href="/mcp" onClick={link('/mcp')}>MCP</a><a href="/docs" onClick={link('/docs')}>Docs</a><a href="/security" onClick={link('/security')}>Security</a>
        </nav>
      </footer>
    </div>
  );
}
