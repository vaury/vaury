// Local cryptography benchmarks. Median and p95 over N iterations after warm-up.
import { cpus, arch, platform, release, totalmem } from 'node:os';
import { writeFileSync } from 'node:fs';
import {
  createKeyBackup, encodePqAuthorizationMessage, generateKeyPair, keyPairFromSeed, prepareVerifierKeyBlob,
  restoreKeyBackup, signWithdrawalPq, verifyWithdrawalPq, withdrawalEip712Digest, type WithdrawalIntent,
} from '../src/index.js';

const intent: WithdrawalIntent = {
  chainId: 4663n, vault: '0x5FbDB2315678afecb367f032d93F642f64180aa3', asset: '0x0000000000000000000000000000000000000000',
  recipient: '0x70997970c51812Dc3a010c55dfb501E0f2a0b4fd', amount: 10n ** 15n, nonce: 1n, deadline: 1_800_000_000n,
};
const stats = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return { iterations: xs.length, medianMs: +s[Math.floor(s.length / 2)]!.toFixed(3), p95Ms: +s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]!.toFixed(3), minMs: +s[0]!.toFixed(3) };
};
async function bench(n: number, fn: () => unknown) {
  for (let i = 0; i < Math.min(5, n); i++) await fn();
  const xs: number[] = [];
  for (let i = 0; i < n; i++) { const t = performance.now(); await fn(); xs.push(performance.now() - t); }
  return stats(xs);
}

const kp = generateKeyPair();
const sig = signWithdrawalPq(kp.seed, intent);
const backup = await createKeyBackup(kp, 'benchmark password 123');
const results = {
  keyGeneration: await bench(200, () => generateKeyPair()),
  signWithdrawal: await bench(200, () => signWithdrawalPq(kp.seed, intent)),
  verifyWithdrawalLocal: await bench(200, () => verifyWithdrawalPq(kp.publicKey, intent, sig)),
  authorizationEncodingPq: await bench(2000, () => encodePqAuthorizationMessage(intent)),
  authorizationEip712Digest: await bench(2000, () => withdrawalEip712Digest(intent)),
  verifierKeyBlobPreparation: await bench(50, () => prepareVerifierKeyBlob(kp.publicKey)),
  backupEncryptArgon2id64MiB: await bench(10, () => createKeyBackup(kp, 'benchmark password 123')),
  backupRestoreArgon2id64MiB: await bench(10, () => restoreKeyBackup(backup, 'benchmark password 123')),
};
const sizes = {
  publicKeyBytes: kp.publicKey.length, privateKeySeedBytes: kp.seed.length, expandedSecretKeyBytes: 2560,
  signatureBytes: sig.length, pqAuthorizationMessageBytes: encodePqAuthorizationMessage(intent).length,
  verifierKeyBlobBytes: prepareVerifierKeyBlob(kp.publicKey).length, backupJsonBytes: JSON.stringify(backup).length,
};
const env = {
  date: new Date().toISOString(), node: process.version, platform: `${platform()} ${release()} ${arch()}`,
  cpu: cpus()[0]?.model, cores: cpus().length, memGiB: Math.round(totalmem() / 2 ** 30),
  libraries: { '@noble/post-quantum': '0.7.1', '@noble/hashes': '2.4.0', viem: '2.58.10' },
  method: 'performance.now() wall time, single thread, warm-up then N iterations; median and p95 reported',
};
console.log(JSON.stringify({ env, sizes, results }, null, 2));
writeFileSync(new URL('../bench-latest.json', import.meta.url), JSON.stringify({ env, sizes, results }, null, 2) + '\n');
