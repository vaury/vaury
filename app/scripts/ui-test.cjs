// Drives the project 9 app in headless Edge with a test wallet that forwards to anvil's unlocked dev accounts.
const puppeteer = require('puppeteer-core');
const OUT = process.argv[2];
const OWNER = '0x14dC79964da2C08b23698B3D3cc7Ca32193d9955';   // anvil #7
const AGENT = '0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f';   // anvil #8
const GUARD = '0xa0Ee7A142d267C1f36714E4a8F75612F20a79720';   // anvil #9
const RECIP = '0x000000000000000000000000000000000000dEaD';
let P;
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); P = p;
  await p.setViewport({ width: 1366, height: 900 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
  await p.evaluateOnNewDocument((owner) => {
    const listeners = {};
    window.__acct = owner;
    window.ethereum = {
      request: async ({ method, params }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [window.__acct];
        if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
        if (method === 'eth_sendTransaction') params = [{ ...params[0], from: window.__acct }];
        const r = await fetch('http://127.0.0.1:8546', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
        const j = await r.json();
        if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; e.data = j.error.data; throw e; }
        return j.result;
      },
      on: (ev, fn) => { (listeners[ev] ||= []).push(fn); },
      removeListener: () => {},
      __emit: (ev, v) => (listeners[ev] || []).forEach((f) => f(v)),
    };
  }, OWNER);
  const click = async (text) => {
    await p.waitForFunction((t) => [...document.querySelectorAll('button')].some((x) => x.textContent.trim() === t && !x.disabled), { timeout: 30000 }, text).catch(() => {});
    const ok = await p.evaluate((t) => { const root = document.querySelector('.modal') || document; const el = [...root.querySelectorAll('button')].find((x) => x.textContent.trim() === t && !x.disabled); if (el) el.click(); return !!el; }, text);
    if (!ok) throw new Error('button not found: ' + text);
  };
  const waitText = (t, ms = 40000) => p.waitForFunction((x) => document.body.innerText.includes(x), { timeout: ms }, t);
  const type = async (sel, v) => { await p.click(sel, { clickCount: 3 }); await p.keyboard.press('Backspace'); await p.type(sel, v); };
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });

  await p.goto('http://localhost:3009/', { waitUntil: 'networkidle0' });
  await shot('01-home');
  await p.goto('http://localhost:3009/app', { waitUntil: 'networkidle0' });
  await click('Connect wallet'); await waitText('Browser wallet'); await click('Browser wallet');
  await waitText('Your treasuries');
  await click('Create treasury');
  await type('#pw', 'correct horse battery'); await type('#pw2', 'correct horse battery');
  await click('Encrypt key');
  await waitText('Download backup file', 60000);
  const client = await p.target().createCDPSession();
  await client.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: OUT }).catch(() => {});
  await click('Download backup file');
  await click('Continue');
  await shot('02-create-step3');
  await click('Create treasury');
  await p.waitForFunction(() => /\/app\/0x/.test(location.pathname), { timeout: 40000 });
  console.log('created', await p.evaluate(() => location.pathname));
  await waitText('Deposit ETH');
  await type('#dep', '0.3'); await click('Deposit'); await waitText('Deposit: done.');
  await shot('03-overview');

  await click('Allowances');
  await waitText('New allowance');
  await type('#ag', AGENT); await type('#m1', '0.01'); await type('#m2', '0.03'); await type('#m4', '0.05');
  await type('#rc', RECIP);
  await click('Sign and create allowance');
  await waitText('Set allowance: done.', 120000);
  await new Promise((r) => setTimeout(r, 9000));
  await shot('04-allowances');

  await click('Owner actions');
  await type('#gd', GUARD); await click('Sign and set guardian'); await waitText('Set guardian: done.', 120000);
  await shot('05-owner');

  // become the agent
  await p.evaluate((a) => { window.__acct = a; window.ethereum.__emit('accountsChanged', [a]); }, AGENT);
  await new Promise((r) => setTimeout(r, 1500));
  await click('Agent');
  await waitText('Check with Guard and spend');
  await type('#sv', '0.005');
  await click('Check with Guard and spend');
  await waitText('Agent spend: done.', 60000);
  await shot('06-agent');
  await type('#sv', '0.02');
  await click('Check with Guard and spend');
  await waitText('Guard: deny', 30000);
  console.log('guard blocked an over-limit spend in the UI');

  // owner again: sentinel + radar pages
  await p.evaluate((a) => { window.__acct = a; window.ethereum.__emit('accountsChanged', [a]); }, OWNER);
  const t = (await p.evaluate(() => location.pathname)).split('/')[2];
  await p.goto('http://localhost:3009/sentinel', { waitUntil: 'networkidle0' });
  await type('input[aria-label="Treasury address"]', t);
  await waitText('Incidents');
  await new Promise((r) => setTimeout(r, 2000));
  await shot('07-sentinel');
  await p.goto('http://localhost:3009/radar', { waitUntil: 'networkidle0' });
  await shot('08-radar');
  await p.goto('http://localhost:3009/mcp', { waitUntil: 'networkidle0' });
  await shot('09-mcp');
  await p.setViewport({ width: 390, height: 844 });
  await p.goto(`http://localhost:3009/app/${t}`, { waitUntil: 'networkidle0' });
  await shot('10-mobile');
  await b.close();
  console.log('UI flow passed');
})().catch(async (e) => { console.error('FAIL', e.message); try { await P.screenshot({ path: `${OUT}/fail.png`, fullPage: true }); console.log(await P.evaluate(() => document.body.innerText.slice(0, 1500))); } catch {} process.exit(1); });
