// Gateway e2e against a running server + local anvil: sign-in, Guard, API keys, MCP, Sentinel, emergency stop, paper.
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, http, parseEther, type Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { foundry } from 'viem/chains';
import { generateKeyPair } from '../../crypto/src/index.ts';
import { factoryArtifact, treasuryArtifact } from '../src/artifacts.ts';
import { dualSign, registrationPop, sortRecipients } from '../src/ops.ts';

const API = process.env.API ?? 'http://127.0.0.1:8590';
const dep = JSON.parse(readFileSync(new URL('../../deployments/31337.json', import.meta.url), 'utf8'));
const owner = privateKeyToAccount('0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a'); // anvil #4
const agent = privateKeyToAccount('0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba'); // anvil #5
const guardian = privateKeyToAccount('0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e'); // anvil #6
const RECIPIENT: Address = '0x000000000000000000000000000000000000cafE';
const pub = createPublicClient({ chain: foundry, transport: http(dep.rpc) });
const wc = (a: any) => createWalletClient({ chain: foundry, transport: http(dep.rpc), account: a });
const TA = treasuryArtifact().abi, FA = factoryArtifact().abi;
let pass = 0;
const ok = (m: string) => { pass++; console.log(`  ok  ${m}`); };
const expect = (c: boolean, m: string) => { if (!c) throw new Error(`FAILED: ${m}`); ok(m); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn: () => Promise<boolean>, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(500); } return false; }

async function api(path: string, opts: { method?: string; body?: unknown; auth?: string } = {}) {
  const r = await fetch(API + path, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers: { ...(opts.body ? { 'content-type': 'application/json' } : {}), ...(opts.auth ? { authorization: opts.auth } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const text = await r.text();
  return { status: r.status, json: text ? JSON.parse(text) : null };
}
async function signIn(acct: any) {
  const n = await api('/v1/auth/nonce', { body: { address: acct.address } });
  const signature = await acct.signMessage({ message: n.json.message });
  const v = await api('/v1/auth/verify', { body: { address: acct.address, signature } });
  return `Session ${v.json.token}`;
}
async function send(acct: any, address: Address, functionName: string, args: any[], value?: bigint) {
  const { request } = await pub.simulateContract({ account: acct, address, abi: TA, functionName, args, value, gas: 30_000_000n });
  const r = await pub.waitForTransactionReceipt({ hash: await wc(acct).writeContract(request) });
  if (r.status !== 'success') throw new Error(`${functionName} reverted`);
}
let rpcId = 1;
const mcp = async (key: string, method: string, params?: unknown) => (await api('/mcp', { body: { jsonrpc: '2.0', id: rpcId++, method, params }, auth: `Bearer ${key}` })).json;
const tool = async (key: string, name: string, args: unknown = {}) => {
  const r = await mcp(key, 'tools/call', { name, arguments: args });
  return { isError: !!r.result?.isError, data: r.result?.isError ? r.result.content[0].text : JSON.parse(r.result.content[0].text) };
};

// --- set up a treasury for this run
const chainId = BigInt(await pub.getChainId());
const kp = generateKeyPair();
const index = BigInt(((await pub.readContract({ address: dep.factory, abi: FA, functionName: 'treasuriesOf', args: [owner.address] })) as Address[]).length);
{
  const { request } = await pub.simulateContract({ account: owner, address: dep.factory, abi: FA, functionName: 'createTreasury', gas: 30_000_000n,
    args: [`0x${Buffer.from(kp.publicKey).toString('hex')}`, registrationPop(kp.seed, kp.publicKey, chainId, dep.factory, owner.address, index)] });
  await pub.waitForTransactionReceipt({ hash: await wc(owner).writeContract(request) });
}
const list = (await pub.readContract({ address: dep.factory, abi: FA, functionName: 'treasuriesOf', args: [owner.address] })) as Address[];
const T = list[list.length - 1]!;
await send(owner, T, 'depositETH', [], parseEther('0.5'));
const ctx = async () => ({ chainId, treasury: T, nonce: (await pub.readContract({ address: T, abi: TA, functionName: 'nonce' })) as bigint, deadline: (await pub.getBlock()).timestamp + 600n });
const signer = { signTypedData: (td: any) => owner.signTypedData(td) };
const dual = async (op: any) => { const s = await dualSign(op, kp.seed, signer); await send(owner, T, s.fn, [s.struct, s.ecdsa, s.pq]); };
const nowTs = (await pub.getBlock()).timestamp;
await dual({ ...(await ctx()), kind: 'SetAllowance', allowanceId: 0n, agent: agent.address, asset: '0x0000000000000000000000000000000000000000', maxPerTx: parseEther('0.05'), periodCap: parseEther('0.2'), periodSeconds: 86400n, totalCap: parseEther('0.3'), expiry: nowTs + 86400n * 7n, recipients: sortRecipients([RECIPIENT]) });
await dual({ ...(await ctx()), kind: 'SetGuardian', guardian: guardian.address });
ok(`treasury ${T} ready (deposit, allowance, guardian)`);

// --- sign-in
const ownerS = await signIn(owner), guardS = await signIn(guardian), agentS = await signIn(agent);
expect((await api('/v1/auth/me', { auth: ownerS })).json.address === owner.address, 'owner signed in with a wallet signature');
expect((await api('/v1/auth/me', { auth: 'Session ' + '0'.repeat(64) })).status === 401, 'unknown session refused');

// --- radar
await sleep(2500);
const st = (await api(`/v1/treasury/${T}`)).json;
expect(st.allowances.length === 1 && st.guardian === guardian.address, 'treasury state read through the API');
expect(await waitFor(async () => (await api(`/v1/radar/owner/${owner.address}`)).json.treasuries.some((t: any) => t.address === T.toLowerCase())), 'Radar lists the treasury under its owner');
expect(await waitFor(async () => (await api(`/v1/treasury/${T}/events`)).json.events.some((e: any) => e.name === 'AllowanceSet')), 'Radar indexed AllowanceSet');

// --- guard
const g1 = (await api('/v1/guard/evaluate', { body: { treasury: T, allowanceId: 0, recipient: RECIPIENT, amountWei: parseEther('0.01').toString() } })).json;
expect(g1.verdict === 'allow', `Guard allows a valid spend (${g1.verdict})`);
const g2 = (await api('/v1/guard/evaluate', { body: { treasury: T, allowanceId: 0, recipient: guardian.address, amountWei: parseEther('0.01').toString() } })).json;
expect(g2.verdict === 'deny' && g2.reasons.some((r: any) => r.code === 'RECIPIENT_NOT_LISTED'), 'Guard denies an unlisted recipient');
const g3 = (await api('/v1/guard/evaluate', { body: { treasury: T, allowanceId: 0, recipient: RECIPIENT, amountWei: parseEther('0.06').toString() } })).json;
expect(g3.verdict === 'deny' && g3.reasons.some((r: any) => r.code === 'SIMULATION_REVERTS'), 'Guard denies an amount the contract would refuse');
expect((await api(`/v1/guard/${T}/policy`, { method: 'PUT', body: { maxShareOfBalancePct: 5 }, auth: agentS })).status === 403, 'non-owner cannot change the Guard policy');
expect((await api(`/v1/guard/${T}/policy`, { method: 'PUT', body: { maxShareOfBalancePct: 5 }, auth: ownerS })).status === 200, 'owner sets a Guard policy (max 5% of balance)');
const g4 = (await api('/v1/guard/evaluate', { body: { treasury: T, allowanceId: 0, recipient: RECIPIENT, amountWei: parseEther('0.04').toString() } })).json;
expect(g4.verdict === 'deny' && g4.reasons.some((r: any) => r.code === 'POLICY_BALANCE_SHARE'), 'Guard applies the owner policy');
await api(`/v1/guard/${T}/policy`, { method: 'PUT', body: {}, auth: ownerS });

// --- keys + MCP
expect((await api('/v1/keys', { body: { treasury: T, allowanceId: 0, label: 'x', scopes: ['read'] }, auth: agentS })).status === 403, 'non-owner cannot create a key');
const k = (await api('/v1/keys', { body: { treasury: T, allowanceId: 0, label: 'trading bot', scopes: ['read', 'guard', 'prepare', 'paper'] }, auth: ownerS })).json;
expect(/^p9_/.test(k.secret), 'owner created a scoped API key');
const kRead = (await api('/v1/keys', { body: { treasury: T, allowanceId: 0, label: 'read only', scopes: ['read'] }, auth: ownerS })).json;
expect((await mcp('p9_000000000000_' + 'a'.repeat(32), 'tools/list'))?.error?.code === -32001, 'MCP refuses a bad key');
const init = await mcp(k.secret, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } });
expect(init.result?.protocolVersion === '2025-06-18', 'MCP initialize');
const tools = (await mcp(k.secret, 'tools/list')).result.tools.map((t: any) => t.name);
expect(tools.includes('prepare_agent_spend') && tools.includes('paper_order'), `MCP lists ${tools.length} tools for the full key`);
const roTools = (await mcp(kRead.secret, 'tools/list')).result.tools.map((t: any) => t.name);
expect(!roTools.includes('prepare_agent_spend') && roTools.includes('treasury_status'), 'read-only key sees only read tools');
expect((await tool(kRead.secret, 'prepare_agent_spend', { recipient: RECIPIENT, amountEth: '0.01' })).isError, 'read-only key cannot prepare a spend');
const s1 = await tool(k.secret, 'treasury_status');
expect(s1.data.balanceEth === '0.5', 'MCP treasury_status');

const prep = await tool(k.secret, 'prepare_agent_spend', { recipient: RECIPIENT, amountEth: '0.01' });
expect(prep.data.prepared && prep.data.unsignedTx.to === T, 'MCP prepared an unsigned agentSpend');
{
  const hash = await wc(agent).sendTransaction({ to: prep.data.unsignedTx.to, data: prep.data.unsignedTx.data, value: 0n });
  const r = await pub.waitForTransactionReceipt({ hash });
  expect(r.status === 'success', 'agent signed and sent the prepared call itself');
}
const bad = await tool(k.secret, 'prepare_agent_spend', { recipient: guardian.address, amountEth: '0.01' });
expect(bad.data.prepared === false && bad.data.guard.verdict === 'deny', 'MCP refuses to prepare a denied spend');

// direct spend that skipped Guard -> Sentinel flags it after it is mined
await send(agent, T, 'agentSpend', [0n, RECIPIENT, parseEther('0.02')]);
await waitFor(async () => (await api(`/v1/sentinel/${T}`)).json.incidents.some((i: any) => i.kind === 'SPEND_WITHOUT_GUARD'));
const inc = (await api(`/v1/sentinel/${T}`)).json.incidents;
expect(inc.some((i: any) => i.kind === 'SPEND_WITHOUT_GUARD'), 'Sentinel flagged the spend that skipped Guard');
expect(inc.filter((i: any) => i.kind === 'SPEND_WITHOUT_GUARD').length === 1, 'the Guard-approved spend was not flagged');
expect(inc.some((i: any) => i.kind === 'GUARDIAN_CHANGED'), 'Sentinel recorded the guardian change');

// emergency stop
expect((await api(`/v1/sentinel/${T}/stop`, { body: { reason: 'x' }, auth: agentS })).status === 403, 'a stranger cannot use the emergency stop');
expect((await api(`/v1/sentinel/${T}/stop`, { body: { reason: 'drill' }, auth: guardS })).json.emergencyStop, 'guardian turned on the emergency stop');
const locked = await tool(k.secret, 'prepare_agent_spend', { recipient: RECIPIENT, amountEth: '0.01' });
expect(locked.isError && /Emergency stop/.test(locked.data), 'MCP refuses while the emergency stop is on');
const gl = (await api('/v1/guard/evaluate', { body: { treasury: T, allowanceId: 0, recipient: RECIPIENT, amountWei: '1' } })).json;
expect(gl.verdict === 'deny' && gl.reasons.some((r: any) => r.code === 'SENTINEL_LOCK'), 'Guard denies while the emergency stop is on');
expect((await api(`/v1/sentinel/${T}/recover`, { body: {}, auth: guardS })).status === 403, 'guardian cannot clear the emergency stop');
expect((await api(`/v1/sentinel/${T}/recover`, { body: {}, auth: ownerS })).json.emergencyStop === null, 'owner cleared it (Recover)');

// paper
const q = await tool(k.secret, 'paper_quote', { symbol: 'ETH' });
if (q.isError) console.log(`  --  paper skipped: ${q.data}`);
else {
  const o = await tool(k.secret, 'paper_order', { symbol: 'ETH', side: 'buy', usd: 1000 });
  const p = await tool(k.secret, 'paper_portfolio');
  expect(!o.isError && o.data.simulated && p.data.positions.length === 1, `paper buy filled at ${q.data.usd} (simulated)`);
}

// revoke key
await api(`/v1/keys/${k.id}`, { method: 'DELETE', auth: ownerS });
expect((await mcp(k.secret, 'tools/list'))?.error?.code === -32001, 'revoked key stops working');
expect((await api(`/v1/audit/${T}`, { auth: ownerS })).json.audit.length > 3, 'audit log has entries for the owner');
console.log(`\n${pass} checks passed`);
