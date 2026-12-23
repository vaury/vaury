// Post-quantum owner key handling. The seed only ever exists in this tab: stored encrypted (Argon2id + AES-GCM backup
// format from the crypto library), unlocked in memory with the password, and wiped after 15 idle minutes.
import {
  createKeyBackup, generateKeyPair, parseKeyBackup, publicKeyFingerprint, restoreKeyBackup, wipe, MIN_PASSWORD_LENGTH,
  type KeyBackupV1, type PqKeyPair,
} from '../../../crypto/src/index.ts';

const STORE = 'p9.pqkeys';
const IDLE_MS = 15 * 60_000;
const unlocked = new Map<string, { kp: PqKeyPair; at: number }>();
const subs = new Set<() => void>();
export const onKeys = (f: () => void) => { subs.add(f); return () => subs.delete(f); };
const emit = () => subs.forEach((f) => f());
export { MIN_PASSWORD_LENGTH };

const load = (): Record<string, KeyBackupV1> => { try { return JSON.parse(localStorage.getItem(STORE) ?? '{}'); } catch { return {}; } };
const save = (m: Record<string, KeyBackupV1>) => localStorage.setItem(STORE, JSON.stringify(m));
export const storedFingerprints = () => Object.keys(load());
export const hasStored = (fp: string) => !!load()[fp.toLowerCase()];
export const isUnlocked = (fp: string) => unlocked.has(fp.toLowerCase());

export function newKey() { return generateKeyPair(); }

export async function encryptAndStore(kp: PqKeyPair, password: string) {
  const backup = await createKeyBackup(kp, password);
  const fp = publicKeyFingerprint(kp.publicKey).toLowerCase();
  const m = load(); m[fp] = backup; save(m);
  unlocked.set(fp, { kp, at: Date.now() });
  emit();
  return { fp, backup };
}

export function downloadBackup(fp: string, name: string) {
  const b = load()[fp.toLowerCase()];
  if (!b) throw new Error('No backup for this key in this browser.');
  const blob = new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function unlock(fp: string, password: string) {
  const b = load()[fp.toLowerCase()];
  if (!b) throw new Error('This browser does not hold the post-quantum key for this treasury. Import your backup file first.');
  const kp = await restoreKeyBackup(b, password).catch(() => { throw new Error('Wrong password, or the backup is damaged.'); });
  if (publicKeyFingerprint(kp.publicKey).toLowerCase() !== fp.toLowerCase()) throw new Error('This backup belongs to a different key.');
  unlocked.set(fp.toLowerCase(), { kp, at: Date.now() });
  emit();
}

export async function importBackup(text: string, password: string) {
  const parsed = parseKeyBackup(text);
  const kp = await restoreKeyBackup(parsed, password).catch(() => { throw new Error('Wrong password, or the file is not a key backup.'); });
  const fp = publicKeyFingerprint(kp.publicKey).toLowerCase();
  const m = load(); m[fp] = parsed; save(m);
  unlocked.set(fp, { kp, at: Date.now() });
  emit();
  return fp;
}

export function seedFor(fp: string): Uint8Array {
  const u = unlocked.get(fp.toLowerCase());
  if (!u) throw new Error('Unlock your post-quantum key first.');
  u.at = Date.now();
  return u.kp.seed;
}

export function lockAll() {
  for (const { kp } of unlocked.values()) wipe(kp.seed as Uint8Array);
  unlocked.clear();
  emit();
}

setInterval(() => {
  let changed = false;
  for (const [fp, u] of unlocked) if (Date.now() - u.at > IDLE_MS) { wipe(u.kp.seed as Uint8Array); unlocked.delete(fp); changed = true; }
  if (changed) emit();
}, 30_000);
