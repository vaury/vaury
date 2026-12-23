// Wallet sign-in: the user signs a one-time message (free, no transaction) and gets a session token.
import { randomBytes, createHash } from 'node:crypto';
import { getAddress, verifyMessage, type Address, type Hex } from 'viem';
import type { FastifyRequest } from 'fastify';
import { db } from './db.ts';
import { config } from './config.ts';

const SESSION_MS = 24 * 3600_000;
const NONCE_MS = 10 * 60_000;

export function signInMessage(address: Address, nonce: string, issued: number) {
  return [
    `${config.appName} sign-in`,
    '',
    'Sign this message to use the monitoring, Guard, Sentinel and API key pages.',
    'This is free and does not send a transaction or move funds.',
    '',
    `Wallet: ${address}`,
    `Chain: ${config.chainId}`,
    `Nonce: ${nonce}`,
    `Issued: ${new Date(issued).toISOString()}`,
  ].join('\n');
}

export function createNonce(addr: string) {
  const address = getAddress(addr);
  const nonce = randomBytes(16).toString('hex');
  const issued = Date.now();
  db.prepare('INSERT INTO nonces (address, nonce, expires) VALUES (?, ?, ?) ON CONFLICT(address) DO UPDATE SET nonce = excluded.nonce, expires = excluded.expires')
    .run(address.toLowerCase(), `${nonce}:${issued}`, issued + NONCE_MS);
  return { message: signInMessage(address, nonce, issued) };
}

export async function verifySignIn(addr: string, signature: Hex) {
  const address = getAddress(addr);
  const row = db.prepare('SELECT nonce, expires FROM nonces WHERE address = ?').get(address.toLowerCase()) as { nonce: string; expires: number } | undefined;
  if (!row || row.expires < Date.now()) throw new Error('Sign-in request expired. Start again.');
  const [nonce, issued] = row.nonce.split(':');
  const ok = await verifyMessage({ address, message: signInMessage(address, nonce!, Number(issued)), signature });
  if (!ok) throw new Error('Signature does not match this wallet.');
  db.prepare('DELETE FROM nonces WHERE address = ?').run(address.toLowerCase());
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, address, expires) VALUES (?, ?, ?)').run(sha(token), address.toLowerCase(), Date.now() + SESSION_MS);
  return { token, address, expires: Date.now() + SESSION_MS };
}

export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export function sessionAddress(req: FastifyRequest): Address | null {
  const h = req.headers.authorization ?? '';
  const m = /^Session ([0-9a-f]{64})$/.exec(h);
  if (!m) return null;
  const row = db.prepare('SELECT address, expires FROM sessions WHERE token = ?').get(sha(m[1]!)) as { address: string; expires: number } | undefined;
  if (!row || row.expires < Date.now()) return null;
  return getAddress(row.address);
}

export function signOut(req: FastifyRequest) {
  const m = /^Session ([0-9a-f]{64})$/.exec(req.headers.authorization ?? '');
  if (m) db.prepare('DELETE FROM sessions WHERE token = ?').run(sha(m[1]!));
}
