// API keys for agents. Each key is scoped to one treasury (and optionally one allowance). Only a SHA-256 hash is stored.
import { randomBytes } from 'node:crypto';
import { db, audit } from './db.ts';
import { sha } from './auth.ts';

export const SCOPES = ['read', 'guard', 'prepare', 'paper'] as const;
export type Scope = (typeof SCOPES)[number];
export type ApiKey = { id: string; owner: string; treasury: string; allowanceId: number | null; label: string; scopes: Scope[]; created: number; lastUsed: number | null; revoked: boolean };

export function createKey(owner: string, treasury: string, allowanceId: number | null, label: string, scopes: Scope[]) {
  const n = (db.prepare('SELECT COUNT(*) n FROM api_keys WHERE owner = ? AND revoked = 0').get(owner.toLowerCase()) as { n: number }).n;
  if (n >= 20) throw new Error('Limit of 20 active keys per wallet. Revoke one first.');
  const id = randomBytes(6).toString('hex');
  const secret = `vry_${id}_${randomBytes(24).toString('base64url')}`;
  db.prepare('INSERT INTO api_keys (id, hash, owner, treasury, allowance_id, label, scopes, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, sha(secret), owner.toLowerCase(), treasury.toLowerCase(), allowanceId, label.slice(0, 60), JSON.stringify(scopes), Date.now());
  audit(owner, treasury, 'key.create', { id, label, scopes, allowanceId });
  return { id, secret };
}

const map = (r: any): ApiKey => ({ id: r.id, owner: r.owner, treasury: r.treasury, allowanceId: r.allowance_id, label: r.label, scopes: JSON.parse(r.scopes), created: r.created, lastUsed: r.last_used, revoked: !!r.revoked });

export function keyFromSecret(secret: string): ApiKey | null {
  if (!/^vry_[0-9a-f]{12}_[A-Za-z0-9_-]{32}$/.test(secret)) return null;
  const r = db.prepare('SELECT * FROM api_keys WHERE hash = ? AND revoked = 0').get(sha(secret));
  if (!r) return null;
  db.prepare('UPDATE api_keys SET last_used = ? WHERE id = ?').run(Date.now(), (r as any).id);
  return map(r);
}

export const keysOf = (owner: string) => (db.prepare('SELECT * FROM api_keys WHERE owner = ? ORDER BY created DESC').all(owner.toLowerCase()) as any[]).map(map);

export function revokeKey(owner: string, id: string) {
  const r = db.prepare('UPDATE api_keys SET revoked = 1 WHERE id = ? AND owner = ?').run(id, owner.toLowerCase());
  if (!r.changes) throw new Error('Key not found.');
  audit(owner, null, 'key.revoke', { id });
}
