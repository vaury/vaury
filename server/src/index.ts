import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import { getAddress, isAddress, zeroAddress, type Address } from 'viem';
import { z } from 'zod';
import { config } from './config.ts';
import { db, audit } from './db.ts';
import { createNonce, sessionAddress, signOut, verifySignIn } from './auth.ts';
import { isTreasury, pub, readTreasury } from './chain.ts';
import { eventsFor, radarStats, radarStatus, startRadar, treasuriesOf } from './radar.ts';
import { evalInput, evaluate, getPolicy, hadApproval, policySchema, recentChecks, setPolicy } from './guard.ts';
import { getRules, incidents, lock, lockOf, recover, rulesSchema, setGuardHook, setRules, startSentinel } from './sentinel.ts';
import { createKey, keyFromSecret, keysOf, revokeKey, SCOPES } from './keys.ts';
import { handleMcp, toolList } from './mcp.ts';
import * as paper from './paper.ts';
import { getSite, isAdmin, setSite, siteSchema } from './site.ts';

const app = Fastify({ logger: { level: 'warn' }, bodyLimit: 256 * 1024, trustProxy: true });
await app.register(cors, { origin: config.allowedOrigins, allowedHeaders: ['content-type', 'authorization', 'mcp-protocol-version', 'mcp-session-id'] });

// small per-IP rate limit
const hits = new Map<string, { n: number; t: number }>();
app.addHook('onRequest', async (req, reply) => {
  const k = req.ip, now = Date.now(), h = hits.get(k);
  if (!h || now - h.t > 60_000) hits.set(k, { n: 1, t: now });
  else if (++h.n > 240) return reply.code(429).send({ error: 'Too many requests. Wait a minute.' });
});

const bad = (reply: FastifyReply, code: number, error: string) => reply.code(code).send({ error });
const need = (req: FastifyRequest, reply: FastifyReply) => {
  const a = sessionAddress(req);
  if (!a) { bad(reply, 401, 'Sign in with your wallet first.'); return null; }
  return a;
};
async function ownedTreasury(req: FastifyRequest, reply: FastifyReply, addr: string, allowGuardian = false) {
  const me = need(req, reply);
  if (!me) return null;
  if (!isAddress(addr) || !(await isTreasury(addr))) { bad(reply, 404, 'Not a treasury from this factory.'); return null; }
  const t = await readTreasury(addr);
  const isOwner = t.owner === me;
  const isGuardian = allowGuardian && t.guardian !== zeroAddress && t.guardian === me;
  if (!isOwner && !isGuardian) { bad(reply, 403, allowGuardian ? 'Only the owner or guardian can do this.' : 'Only the owner can do this.'); return null; }
  return { me, t, role: isOwner ? 'owner' : 'guardian' };
}

// ---------- public
app.get('/health', async () => ({ ok: true, chainId: config.chainId, radar: radarStatus() }));
app.get('/v1/config', async () => ({ chainId: config.chainId, factory: config.factory, helper: config.helper, verifier: config.verifier, registry: config.registry, ethCap: config.ethCap.toString(), rpc: config.chainId === 31337 ? config.rpc : undefined, scopes: SCOPES, tools: toolList() }));

app.post('/v1/auth/nonce', async (req, reply) => {
  const b = z.object({ address: z.string().refine(isAddress) }).safeParse(req.body);
  if (!b.success) return bad(reply, 400, 'Wallet address required.');
  return createNonce(b.data.address);
});
app.post('/v1/auth/verify', async (req, reply) => {
  const b = z.object({ address: z.string().refine(isAddress), signature: z.string().regex(/^0x[0-9a-fA-F]+$/) }).safeParse(req.body);
  if (!b.success) return bad(reply, 400, 'Address and signature required.');
  try { return await verifySignIn(b.data.address, b.data.signature as `0x${string}`); } catch (e) { return bad(reply, 401, (e as Error).message); }
});
app.get('/v1/auth/me', async (req, reply) => { const a = need(req, reply); if (a) return { address: a }; });
app.post('/v1/auth/logout', async (req) => { signOut(req); return { ok: true }; });

// ---------- site settings
app.get('/v1/site', async () => getSite());
app.get('/v1/admin/me', async (req, reply) => { const me = need(req, reply); if (me) return { address: me, admin: isAdmin(me) }; });
app.put('/v1/admin/site', async (req, reply) => {
  const me = need(req, reply);
  if (!me) return;
  if (!isAdmin(me)) return bad(reply, 403, 'Not an admin wallet.');
  const b = siteSchema.safeParse(req.body);
  if (!b.success) return bad(reply, 400, b.error.issues[0]?.message ?? 'Invalid settings.');
  setSite(me, b.data);
  return getSite();
});

// ---------- Radar (public, read-only)
app.get('/v1/radar/stats', async () => radarStats());
app.get('/v1/radar/owner/:owner', async (req, reply) => {
  const { owner } = req.params as { owner: string };
  if (!isAddress(owner)) return bad(reply, 400, 'Bad address.');
  return { treasuries: treasuriesOf(owner) };
});
app.get('/v1/treasury/:addr', async (req, reply) => {
  const { addr } = req.params as { addr: string };
  if (!isAddress(addr) || !(await isTreasury(addr))) return bad(reply, 404, 'Not a treasury from this factory.');
  return { ...(await readTreasury(addr)), emergencyStop: lockOf(addr) ?? null };
});
app.get('/v1/treasury/:addr/events', async (req, reply) => {
  const { addr } = req.params as { addr: string };
  if (!isAddress(addr)) return bad(reply, 400, 'Bad address.');
  const q = req.query as { limit?: string; before?: string };
  return { events: eventsFor(addr, Math.min(200, Number(q.limit ?? 100)), q.before ? Number(q.before) : undefined) };
});

// ---------- Guard
app.post('/v1/guard/evaluate', async (req, reply) => {
  const b = evalInput.safeParse(req.body);
  if (!b.success) return bad(reply, 400, 'Need treasury, allowanceId, recipient and amountWei.');
  if (!(await isTreasury(b.data.treasury))) return bad(reply, 404, 'Not a treasury from this factory.');
  return evaluate(b.data, sessionAddress(req) ? `web:${sessionAddress(req)}` : 'web');
});
app.get('/v1/guard/:addr', async (req, reply) => {
  const { addr } = req.params as { addr: string };
  if (!isAddress(addr)) return bad(reply, 400, 'Bad address.');
  return { policy: getPolicy(addr), checks: recentChecks(addr) };
});
app.put('/v1/guard/:addr/policy', async (req, reply) => {
  const o = await ownedTreasury(req, reply, (req.params as any).addr);
  if (!o) return;
  const p = policySchema.safeParse(req.body);
  if (!p.success) return bad(reply, 400, p.error.issues[0]?.message ?? 'Invalid policy.');
  setPolicy(o.t.address, p.data);
  audit(o.me, o.t.address, 'guard.policy', p.data);
  return { policy: p.data };
});

// ---------- Sentinel
app.get('/v1/sentinel/:addr', async (req, reply) => {
  const { addr } = req.params as { addr: string };
  if (!isAddress(addr)) return bad(reply, 400, 'Bad address.');
  const me = sessionAddress(req);
  const rules = getRules(addr);
  return { emergencyStop: lockOf(addr) ?? null, incidents: incidents(addr), rules: me ? rules : { ...rules, telegramChatId: rules.telegramChatId ? 'set' : null } };
});
app.put('/v1/sentinel/:addr/rules', async (req, reply) => {
  const o = await ownedTreasury(req, reply, (req.params as any).addr);
  if (!o) return;
  const r = rulesSchema.safeParse(req.body);
  if (!r.success) return bad(reply, 400, r.error.issues[0]?.message ?? 'Invalid rules.');
  setRules(o.t.address, r.data);
  audit(o.me, o.t.address, 'sentinel.rules', r.data);
  return { rules: r.data };
});
app.post('/v1/sentinel/:addr/stop', async (req, reply) => {
  const o = await ownedTreasury(req, reply, (req.params as any).addr, true);
  if (!o) return;
  const reason = String((req.body as any)?.reason ?? 'manual').slice(0, 200) || 'manual';
  if (lockOf(o.t.address)) return { emergencyStop: lockOf(o.t.address) };
  lock(o.t.address, `${o.role}:${o.me}`, reason);
  return { emergencyStop: lockOf(o.t.address) };
});
app.post('/v1/sentinel/:addr/recover', async (req, reply) => {
  const o = await ownedTreasury(req, reply, (req.params as any).addr);
  if (!o) return;
  recover(o.t.address, o.me);
  return { emergencyStop: null };
});

// ---------- API keys (owner)
app.get('/v1/keys', async (req, reply) => { const me = need(req, reply); if (me) return { keys: keysOf(me) }; });
app.post('/v1/keys', async (req, reply) => {
  const b = z.object({
    treasury: z.string().refine(isAddress), allowanceId: z.number().int().min(0).nullable().default(null),
    label: z.string().min(1).max(60), scopes: z.array(z.enum(SCOPES)).min(1),
  }).safeParse(req.body);
  if (!b.success) return bad(reply, 400, 'Need treasury, label and at least one scope.');
  const o = await ownedTreasury(req, reply, b.data.treasury);
  if (!o) return;
  if (b.data.allowanceId !== null && !o.t.allowances[b.data.allowanceId]) return bad(reply, 400, 'That allowance does not exist.');
  try { return createKey(o.me, o.t.address, b.data.allowanceId, b.data.label, b.data.scopes); } catch (e) { return bad(reply, 400, (e as Error).message); }
});
app.delete('/v1/keys/:id', async (req, reply) => {
  const me = need(req, reply);
  if (!me) return;
  try { revokeKey(me, (req.params as any).id); return { ok: true }; } catch (e) { return bad(reply, 404, (e as Error).message); }
});
app.get('/v1/audit/:addr', async (req, reply) => {
  const o = await ownedTreasury(req, reply, (req.params as any).addr);
  if (!o) return;
  return { audit: db.prepare('SELECT ts, actor, action, detail FROM audit WHERE treasury = ? ORDER BY ts DESC LIMIT 200').all(o.t.address.toLowerCase()) };
});

// ---------- Paper trading (wallet session, simulated)
app.get('/v1/paper/quote/:sym', async (req, reply) => {
  const sym = String((req.params as any).sym).toUpperCase() as paper.Sym;
  if (!paper.SYMBOLS.includes(sym)) return bad(reply, 400, 'Unknown symbol.');
  try { return { symbol: sym, usd: await paper.price(sym) }; } catch (e) { return bad(reply, 503, (e as Error).message); }
});
app.get('/v1/paper', async (req, reply) => {
  const me = need(req, reply);
  if (!me) return;
  try { return { ...(await paper.portfolio(`wallet:${me.toLowerCase()}`)), history: paper.history(`wallet:${me.toLowerCase()}`) }; } catch (e) { return bad(reply, 503, (e as Error).message); }
});
app.post('/v1/paper/order', async (req, reply) => {
  const me = need(req, reply);
  if (!me) return;
  const b = z.object({ symbol: z.enum(paper.SYMBOLS), side: z.enum(['buy', 'sell']), usd: z.number().positive(), note: z.string().max(200).optional() }).safeParse(req.body);
  if (!b.success) return bad(reply, 400, 'Need symbol, side and a USD amount.');
  try { return await paper.order(`wallet:${me.toLowerCase()}`, b.data.symbol, b.data.side, b.data.usd, b.data.note); } catch (e) { return bad(reply, 400, (e as Error).message); }
});
app.post('/v1/paper/reset', async (req, reply) => { const me = need(req, reply); if (me) { paper.reset(`wallet:${me.toLowerCase()}`); return { ok: true }; } });

// ---------- MCP
const mcp = async (req: FastifyRequest, reply: FastifyReply) => {
  const m = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
  const key = m ? keyFromSecret(m[1]!) : null;
  if (!key) return reply.code(401).header('www-authenticate', 'Bearer').send({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Missing or invalid API key.' } });
  const out = await handleMcp(key, req.body);
  if (out === null) return reply.code(202).send();
  return out;
};
app.post('/mcp', mcp);
app.get('/mcp', async (_req, reply) => reply.code(405).header('allow', 'POST').send({ error: 'Use POST with JSON-RPC.' }));

setGuardHook(hadApproval);
startSentinel();
startRadar();
await app.listen({ port: config.port, host: config.host });
console.log(`gateway on http://${config.host}:${config.port} (chain ${config.chainId}, factory ${config.factory}, head ${await pub.getBlockNumber()})`);
