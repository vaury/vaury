import { useEffect, useState } from 'react';
import { APP_NAME, CHAIN_ID } from './lib/config.ts';
import { tryReconnect } from './lib/wallet.ts';
import { TreasuryPage } from './pages/Treasury.tsx';
import { GuardPage, McpPage, RadarPage, SentinelPage, TradingPage } from './pages/Gateway.tsx';
import { Security } from './pages/Static.tsx';
import { DocsPage } from './pages/Docs.tsx';
import { AdminPage } from './pages/Admin.tsx';
import { Landing } from './landing/Landing.tsx';
import { WalletButton, useAsync } from './ui.tsx';
import { api } from './lib/api.ts';
import { Social } from './landing/Social.tsx';

const NAV: [string, string][] = [['/app', 'Treasury+'], ['/guard', 'Guard'], ['/sentinel', 'Sentinel'], ['/radar', 'Radar'], ['/mcp', 'MCP'], ['/trading', 'Paper trading'], ['/docs', 'Docs'], ['/security', 'Security']];

export function App() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => { tryReconnect(); const f = () => setPath(location.pathname); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, []);
  const go = (p: string) => { history.pushState(null, '', p); setPath(p); scrollTo(0, 0); };
  const seg = path.split('/').filter(Boolean);
  const page = (() => {
    switch (seg[0]) {
      case 'app': return <TreasuryPage sel={seg[1]} go={go} />;
      case 'guard': return <GuardPage />;
      case 'sentinel': return <SentinelPage />;
      case 'radar': return <RadarPage />;
      case 'mcp': return <McpPage />;
      case 'trading': return <TradingPage />;
      case 'security': return <Security />;
      case 'docs': return <DocsPage />;
      case 'admin': return <AdminPage />;
      default: return null;
    }
  })();
  if (!page) return <Landing go={go} />;
  return (
    <>
      <header className="top"><div className="wrap">
        <a className="brand" href="/" onClick={(e) => { e.preventDefault(); go('/'); }}><img src="/icon-512.png" alt="" width={28} height={28} />{APP_NAME}</a>
        <nav className="main">{NAV.map(([p, l]) => <a key={p} href={p} className={path.startsWith(p) ? 'on' : ''} onClick={(e) => { e.preventDefault(); go(p); }}>{l}</a>)}</nav>
        <AppSocial />
        <WalletButton />
      </div></header>
      <main><div className="wrap">{page}</div></main>
      <footer className="foot"><div className="wrap">Chain {CHAIN_ID}{CHAIN_ID !== 57073 && ' (local test chain)'}. Experimental, unaudited. Times in UTC.</div></footer>
    </>
  );
}

function AppSocial() {
  const site = useAsync<any>(() => api('/v1/site', { auth: false }), []);
  return <Social className="app" x={site.data?.xUrl} github={site.data?.githubUrl} />;
}
