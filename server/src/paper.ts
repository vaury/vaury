// Paper trading: simulated spot positions at live public prices. No order reaches any exchange.
import { db } from './db.ts';

export const SYMBOLS = ['ETH', 'BTC', 'SOL'] as const;
export type Sym = (typeof SYMBOLS)[number];
const START_CASH = 10_000;
const FEE = 0.001;
const cache = new Map<string, { p: number; t: number }>();

const GECKO: Record<Sym, string> = { ETH: 'ethereum', BTC: 'bitcoin', SOL: 'solana' };
const SOURCES: ((s: Sym) => Promise<number>)[] = [
  async (s) => Number((await get(`https://api.coinbase.com/v2/prices/${s}-USD/spot`)).data.amount),
  async (s) => Number((await get(`https://api.coingecko.com/api/v3/simple/price?ids=${GECKO[s]}&vs_currencies=usd`))[GECKO[s]].usd),
  async (s) => Number(Object.values((await get(`https://api.kraken.com/0/public/Ticker?pair=${s === 'BTC' ? 'XBT' : s}USD`)).result as any)[0].c[0]),
];
async function get(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(5000), headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json() as Promise<any>;
}

export async function price(sym: Sym): Promise<number> {
  const c = cache.get(sym);
  if (c && Date.now() - c.t < 15_000) return c.p;
  for (const src of SOURCES) {
    try {
      const p = await src(sym);
      if (p > 0 && Number.isFinite(p)) { cache.set(sym, { p, t: Date.now() }); return p; }
    } catch { /* next source */ }
  }
  if (c && Date.now() - c.t < 10 * 60_000) return c.p;
  throw new Error('Price feed unavailable. Try again.');
}

function account(id: string) {
  db.prepare('INSERT OR IGNORE INTO paper_accounts (id, cash, created) VALUES (?, ?, ?)').run(id, START_CASH, Date.now());
  return db.prepare('SELECT * FROM paper_accounts WHERE id = ?').get(id) as { id: string; cash: number };
}

export async function portfolio(id: string) {
  const a = account(id);
  const pos = db.prepare('SELECT symbol, qty, avg FROM paper_positions WHERE account = ? AND qty > 0').all(id) as { symbol: Sym; qty: number; avg: number }[];
  let value = a.cash;
  const positions = [];
  for (const p of pos) {
    const px = await price(p.symbol);
    value += p.qty * px;
    positions.push({ ...p, price: px, value: p.qty * px, pnl: (px - p.avg) * p.qty });
  }
  return { simulated: true, cash: round(a.cash), equity: round(value), pnl: round(value - START_CASH), positions };
}

export async function order(id: string, symbol: Sym, side: 'buy' | 'sell', usd: number, note = '') {
  if (!SYMBOLS.includes(symbol)) throw new Error(`Unknown symbol. Use ${SYMBOLS.join(', ')}.`);
  if (!(usd > 0) || usd > 1_000_000) throw new Error('Amount must be between 0 and 1,000,000 USD.');
  const a = account(id);
  const px = await price(symbol);
  const cur = db.prepare('SELECT qty, avg FROM paper_positions WHERE account = ? AND symbol = ?').get(id, symbol) as { qty: number; avg: number } | undefined;
  let qty = usd / px;
  if (side === 'buy') {
    const cost = usd * (1 + FEE);
    if (cost > a.cash + 1e-9) throw new Error(`Not enough paper cash (${round(a.cash)} USD).`);
    const nq = (cur?.qty ?? 0) + qty;
    const avg = ((cur?.qty ?? 0) * (cur?.avg ?? 0) + qty * px) / nq;
    db.prepare('INSERT INTO paper_positions (account, symbol, qty, avg) VALUES (?, ?, ?, ?) ON CONFLICT(account, symbol) DO UPDATE SET qty = excluded.qty, avg = excluded.avg').run(id, symbol, nq, avg);
    db.prepare('UPDATE paper_accounts SET cash = cash - ? WHERE id = ?').run(cost, id);
  } else {
    if (!cur || cur.qty <= 0) throw new Error(`No ${symbol} position to sell.`);
    qty = Math.min(qty, cur.qty);
    db.prepare('UPDATE paper_positions SET qty = ? WHERE account = ? AND symbol = ?').run(cur.qty - qty, id, symbol);
    db.prepare('UPDATE paper_accounts SET cash = cash + ? WHERE id = ?').run(qty * px * (1 - FEE), id);
  }
  db.prepare('INSERT INTO paper_orders (account, ts, symbol, side, qty, price, note) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, Date.now(), symbol, side, qty, px, note.slice(0, 200));
  return { simulated: true, symbol, side, qty, price: px, fee: round(qty * px * FEE) };
}

export const history = (id: string, limit = 50) =>
  db.prepare('SELECT ts, symbol, side, qty, price, note FROM paper_orders WHERE account = ? ORDER BY ts DESC LIMIT ?').all(id, limit);

export function reset(id: string) {
  db.prepare('DELETE FROM paper_positions WHERE account = ?').run(id);
  db.prepare('DELETE FROM paper_orders WHERE account = ?').run(id);
  db.prepare('UPDATE paper_accounts SET cash = ? WHERE id = ?').run(START_CASH, id);
}
const round = (n: number) => Math.round(n * 100) / 100;
