import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.ts';

mkdirSync(config.dataDir, { recursive: true });
export const db = new DatabaseSync(`${config.dataDir}gateway-${config.chainId}.db`);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
db.exec(`
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, address TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS nonces (address TEXT PRIMARY KEY, nonce TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS treasuries (address TEXT PRIMARY KEY, owner TEXT NOT NULL, fingerprint TEXT NOT NULL, idx INTEGER NOT NULL, block INTEGER NOT NULL, tx TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS treasuries_owner ON treasuries(owner);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, treasury TEXT NOT NULL, name TEXT NOT NULL, block INTEGER NOT NULL, log_index INTEGER NOT NULL,
  tx TEXT NOT NULL, ts INTEGER NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS events_treasury ON events(treasury, block DESC, log_index DESC);
CREATE TABLE IF NOT EXISTS guard_policies (treasury TEXT PRIMARY KEY, policy TEXT NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS guard_checks (id INTEGER PRIMARY KEY AUTOINCREMENT, treasury TEXT NOT NULL, ts INTEGER NOT NULL, verdict TEXT NOT NULL, input TEXT NOT NULL, reasons TEXT NOT NULL, source TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sentinel_rules (treasury TEXT PRIMARY KEY, rules TEXT NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sentinel_locks (treasury TEXT PRIMARY KEY, locked_by TEXT NOT NULL, reason TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS incidents (id INTEGER PRIMARY KEY AUTOINCREMENT, treasury TEXT NOT NULL, ts INTEGER NOT NULL, level TEXT NOT NULL, kind TEXT NOT NULL, message TEXT NOT NULL, event_id TEXT, resolved INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS incidents_treasury ON incidents(treasury, ts DESC);
CREATE TABLE IF NOT EXISTS api_keys (id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, owner TEXT NOT NULL, treasury TEXT NOT NULL, allowance_id INTEGER, label TEXT NOT NULL, scopes TEXT NOT NULL, created INTEGER NOT NULL, last_used INTEGER, revoked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, actor TEXT NOT NULL, treasury TEXT, action TEXT NOT NULL, detail TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS audit_treasury ON audit(treasury, ts DESC);
CREATE TABLE IF NOT EXISTS paper_accounts (id TEXT PRIMARY KEY, cash REAL NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS paper_positions (account TEXT NOT NULL, symbol TEXT NOT NULL, qty REAL NOT NULL, avg REAL NOT NULL, PRIMARY KEY (account, symbol));
CREATE TABLE IF NOT EXISTS paper_orders (id INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT NOT NULL, ts INTEGER NOT NULL, symbol TEXT NOT NULL, side TEXT NOT NULL, qty REAL NOT NULL, price REAL NOT NULL, note TEXT NOT NULL);
`);

export const kvGet = (k: string) => (db.prepare('SELECT v FROM kv WHERE k = ?').get(k) as { v: string } | undefined)?.v;
export const kvSet = (k: string, v: string) => db.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, v);
export const audit = (actor: string, treasury: string | null, action: string, detail: unknown) =>
  db.prepare('INSERT INTO audit (ts, actor, treasury, action, detail) VALUES (?, ?, ?, ?, ?)').run(Date.now(), actor, treasury?.toLowerCase() ?? null, action, JSON.stringify(detail ?? {}));
