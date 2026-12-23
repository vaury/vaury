import { useEffect, useMemo, useState } from 'react';
import { OldMastersPreloader } from './OldMasters.tsx';
import { API, CHAIN_ID } from '../lib/config.ts';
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
        brand="V."
        eyebrow="Treasury+ · Robinhood Chain"
        tagline="Your agent spends. You keep the keys."
        nav={[{ label: 'Treasury+', href: '/app' }, { label: 'Security', href: '/security' }, { label: 'Guard', href: '/guard' }, { label: 'MCP', href: '/mcp' }]}
        labels={['ECDSA', 'ML-DSA-44']}
        asides={[
          { title: 'The treasury', text: 'An ETH treasury you deploy and own. No admin key, no upgrade path, nobody else can move it.' },
          { title: 'The agent', text: 'Your agent spends with its own key, inside limits you sign. Nothing more, until you say so.' },
        ]}
        annotations={[{ x: 31, y: 44, label: 'ECDSA' }, { x: 64, y: 34, label: 'ML-DSA-44' }, { x: 47, y: 58, label: '0.0010 ETH' }]}
        plate="Pl. IX"
        loadingLabel="Sealing"
        cta={{ label: 'Open Treasury+', href: '/app' }}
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

      <section className="vl-sky" style={{ ['--clouds' as any]: clouds(43), ['--fx' as any]: '75%' }}>
        <div className="vl-sec vl-split">
          <div className="vl-copy">
            <h2 className="vl-title">Guard, Sentinel, Radar</h2>
            <Orn />
            <ul className="vl-list">
              <li><Star /><span><b>Guard</b> simulates a planned spend on chain and applies your policy before the agent sends it.</span></li>
              <li><Star /><span><b>Sentinel</b> watches every treasury event, flags spends that skipped Guard and holds an emergency stop.</span></li>
              <li><Star /><span><b>Radar</b> shows the public activity of every treasury the factory made.</span></li>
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

      <section className="vl-sky" style={{ ['--clouds' as any]: clouds(71), ['--fx' as any]: '50%' }}>
        <div className="vl-sec vl-end">
          <h2 className="vl-title">Keep the Keys</h2>
          <p style={{ color: "#f1dcc8", maxWidth: '52ch', margin: '0 auto 18px' }}>Give your agent capital without giving it your wallet. Experimental and unaudited: deposits are capped, so start small.</p>
          <div><a className="vl-btn" href="/app" onClick={link('/app')}>Open Treasury+</a><a className="vl-btn ghost" href="/security" onClick={link('/security')}>Security model</a></div>
        </div>
      </section>

      <footer className="vl-foot">
        <span>Vaury · Chain {CHAIN_ID}{CHAIN_ID !== 4663 ? ' (local test chain)' : ''} · Built on the MIT QYRON contracts</span>
        <nav>
          <a href="/app" onClick={link('/app')}>Treasury+</a><a href="/guard" onClick={link('/guard')}>Guard</a><a href="/sentinel" onClick={link('/sentinel')}>Sentinel</a>
          <a href="/radar" onClick={link('/radar')}>Radar</a><a href="/mcp" onClick={link('/mcp')}>MCP</a><a href="/security" onClick={link('/security')}>Security</a>
        </nav>
      </footer>
    </div>
  );
}
