// Radar: indexes the factory and every treasury it created, so activity can be shown and watched.
import { decodeEventLog, getAddress, type Address, type Log } from 'viem';
import { config } from './config.ts';
import { db, kvGet, kvSet } from './db.ts';
import { pub, FACTORY_ABI, TREASURY_ABI } from './chain.ts';

type Listener = (e: IndexedEvent) => void;
export type IndexedEvent = { id: string; treasury: string; name: string; block: number; logIndex: number; tx: string; ts: number; data: Record<string, unknown> };
const listeners: Listener[] = [];
export const onEvent = (l: Listener) => listeners.push(l);

const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x));
let running = false;
let lastError = '';
let lastRun = 0;

export function radarStatus() {
  return { cursor: Number(kvGet('radar.cursor') ?? config.deployBlock - 1n), lastRun, lastError, treasuries: (db.prepare('SELECT COUNT(*) n FROM treasuries').get() as { n: number }).n };
}

async function tick() {
  const head = await pub.getBlockNumber();
  let from = BigInt(kvGet('radar.cursor') ?? (config.deployBlock - 1n).toString()) + 1n;
  while (from <= head) {
    const to = from + config.radarMaxRange - 1n < head ? from + config.radarMaxRange - 1n : head;
    const created = await pub.getLogs({ address: config.factory, fromBlock: from, toBlock: to });
    for (const l of created) {
      try {
        const d = decodeEventLog({ abi: FACTORY_ABI, data: l.data, topics: l.topics });
        if (d.eventName !== 'TreasuryCreated') continue;
        const a = d.args as any;
        db.prepare('INSERT OR IGNORE INTO treasuries (address, owner, fingerprint, idx, block, tx) VALUES (?, ?, ?, ?, ?, ?)')
          .run(getAddress(a.treasury).toLowerCase(), getAddress(a.owner).toLowerCase(), a.pkFingerprint, Number(a.index), Number(l.blockNumber), l.transactionHash);
      } catch { /* not ours */ }
    }
    const addrs = (db.prepare('SELECT address FROM treasuries').all() as { address: string }[]).map((r) => getAddress(r.address));
    if (addrs.length) {
      for (let i = 0; i < addrs.length; i += 200) {
        const logs = await pub.getLogs({ address: addrs.slice(i, i + 200) as Address[], fromBlock: from, toBlock: to });
        await store(logs);
      }
    }
    kvSet('radar.cursor', to.toString());
    from = to + 1n;
  }
}

const tsCache = new Map<bigint, number>();
async function blockTime(n: bigint) {
  if (!tsCache.has(n)) {
    tsCache.set(n, Number((await pub.getBlock({ blockNumber: n })).timestamp));
    if (tsCache.size > 2000) { const k = tsCache.keys().next().value; if (k !== undefined) tsCache.delete(k); }
  }
  return tsCache.get(n)!;
}

async function store(logs: Log[]) {
  for (const l of logs) {
    let d;
    try { d = decodeEventLog({ abi: TREASURY_ABI, data: l.data, topics: l.topics }); } catch { continue; }
    const id = `${l.transactionHash}:${l.logIndex}`;
    const e: IndexedEvent = {
      id, treasury: getAddress(l.address).toLowerCase(), name: String(d.eventName), block: Number(l.blockNumber), logIndex: Number(l.logIndex),
      tx: l.transactionHash!, ts: await blockTime(l.blockNumber!), data: JSON.parse(json(d.args ?? {})),
    };
    const r = db.prepare('INSERT OR IGNORE INTO events (id, treasury, name, block, log_index, tx, ts, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(e.id, e.treasury, e.name, e.block, e.logIndex, e.tx, e.ts, JSON.stringify(e.data));
    if (r.changes) for (const fn of listeners) { try { fn(e); } catch (err) { console.error('listener', err); } }
  }
}

export function startRadar() {
  const loop = async () => {
    if (!running) {
      running = true;
      try { await tick(); lastError = ''; } catch (e) { lastError = (e as Error).message.slice(0, 300); }
      lastRun = Date.now();
      running = false;
    }
    setTimeout(loop, config.radarIntervalMs);
  };
  loop();
}

export function eventsFor(treasury: string, limit = 100, before?: number) {
  const rows = db.prepare(`SELECT * FROM events WHERE treasury = ? ${before ? 'AND block < ?' : ''} ORDER BY block DESC, log_index DESC LIMIT ?`)
    .all(...(before ? [treasury.toLowerCase(), before, limit] : [treasury.toLowerCase(), limit])) as any[];
  return rows.map((r) => ({ id: r.id, treasury: r.treasury, name: r.name, block: r.block, logIndex: r.log_index, tx: r.tx, ts: r.ts, data: JSON.parse(r.data) }));
}

export function treasuriesOf(owner: string) {
  return db.prepare('SELECT * FROM treasuries WHERE owner = ? ORDER BY idx').all(owner.toLowerCase());
}

export function radarStats() {
  const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  return {
    treasuries: one('SELECT COUNT(*) n FROM treasuries'),
    owners: one('SELECT COUNT(DISTINCT owner) n FROM treasuries'),
    agentSpends: one("SELECT COUNT(*) n FROM events WHERE name = 'AgentSpent'"),
    freezes: one("SELECT COUNT(*) n FROM events WHERE name = 'Frozen'"),
    allowances: one("SELECT COUNT(*) n FROM events WHERE name = 'AllowanceSet' AND json_extract(data, '$.created') = 1"),
    recent: (db.prepare('SELECT treasury, name, block, tx, ts FROM events ORDER BY block DESC, log_index DESC LIMIT 20').all()),
  };
}
