// Writes contracts/test/fixtures/*.json consumed by Foundry tests (no ffi). Fully deterministic:
// fixed seeds + deterministic ML-DSA signing, so regeneration is byte-identical.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { hexToBytes } from '@noble/hashes/utils.js';
import {
  encodePqAuthorizationMessage, keyPairFromSeed, prepareVerifierKeyBlob, signMessage, toHex,
  withdrawalEip712Digest, type WithdrawalIntent,
} from '../src/index.js';

const out = new URL('../../qyron-contracts/test/fixtures/', import.meta.url);
const acvp = new URL('../tests/vectors/acvp/', import.meta.url);
mkdirSync(out, { recursive: true });
const load = (f: string) => JSON.parse(readFileSync(new URL(f, acvp), 'utf8')).testGroups.filter((g: any) => g.parameterSet === 'ML-DSA-44');
const h = (s: string) => hexToBytes(s);
const write = (name: string, v: unknown) =>
  writeFileSync(new URL(name, out), JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x), 1) + '\n');

// ---- 1. NIST ACVP cases the on-chain verifier can express (external, pure, EMPTY context)
const cases: { name: string; pk: string; message: string; signature: string; expected: boolean }[] = [];
for (const g of load('ML-DSA-sigGen-FIPS204.json'))
  if (g.signatureInterface === 'external' && g.preHash === 'pure')
    for (const t of g.tests) if (!t.context) cases.push({ name: `sigGen tg${g.tgId} tc${t.tcId}`, pk: t.pk, message: t.message, signature: t.signature, expected: true });
for (const g of load('ML-DSA-sigVer-FIPS204.json'))
  if (g.signatureInterface === 'external' && g.preHash === 'pure')
    for (const t of g.tests) if (!t.context) cases.push({ name: `sigVer tg${g.tgId} tc${t.tcId} (${t.reason})`, pk: t.pk, message: t.message, signature: t.signature, expected: t.testPassed });
// Engine signatures under NIST keyGen keys (ACVP keyGen tc 1..5): engine signer ↔ EVM verifier
for (const t of load('ML-DSA-keyGen-FIPS204.json')[0].tests.slice(0, 5)) {
  const kp = keyPairFromSeed(h(t.seed));
  const message = new TextEncoder().encode(`QYRON engine interop, ACVP keyGen tc${t.tcId}`);
  cases.push({ name: `engine-signed under ACVP keyGen tc${t.tcId}`, pk: t.pk, message: toHex(message).slice(2), signature: toHex(signMessage(kp.seed, message, { deterministic: true })).slice(2), expected: true });
}
write('acvp_onchain.json', {
  names: cases.map((c) => c.name),
  blobs: cases.map((c) => toHex(prepareVerifierKeyBlob(h(c.pk)))),
  messages: cases.map((c) => '0x' + c.message.toLowerCase()),
  signatures: cases.map((c) => '0x' + c.signature.toLowerCase()),
  expected: cases.map((c) => c.expected),
});

// ---- 2. Withdrawal authorization interop: engine key + signature over the Solidity-computed message
const kpA = keyPairFromSeed(new Uint8Array(32).fill(0xa1));
const kpB = keyPairFromSeed(new Uint8Array(32).fill(0xb2));
const base: WithdrawalIntent = {
  chainId: 4663n, vault: '0x5FbDB2315678afecb367f032d93F642f64180aa3', asset: '0x0000000000000000000000000000000000000000',
  recipient: '0x70997970c51812Dc3a010c55dfb501E0f2a0b4fd', amount: 1_000_000_000_000_000n, nonce: 7n, deadline: 1_800_000_000n,
};
write('interop.json', {
  publicKey: toHex(kpA.publicKey),
  blobA: toHex(prepareVerifierKeyBlob(kpA.publicKey)),
  blobB: toHex(prepareVerifierKeyBlob(kpB.publicKey)),
  intent: base,
  pqMessage: toHex(encodePqAuthorizationMessage(base)),
  signature: toHex(signMessage(kpA.seed, encodePqAuthorizationMessage(base), { deterministic: true })),
});

// ---- 3. Cross-language encoding vectors (TS expected outputs; Solidity recomputes from fields)
const intents: WithdrawalIntent[] = [
  base,
  { ...base, chainId: 1n },
  { ...base, vault: '0x0000000000000000000000000000000000000001' },
  { ...base, asset: '0xdAC17F958D2ee523a2206206994597C13D831ec7' },
  { ...base, recipient: '0xffffffffffffffffffffffffffffffffffffffff' },
  { ...base, amount: (1n << 256n) - 1n },
  { ...base, nonce: (1n << 256n) - 1n },
  { ...base, deadline: 1n },
];
write('auth_vectors.json', {
  chainIds: intents.map((i) => i.chainId), vaults: intents.map((i) => i.vault), assets: intents.map((i) => i.asset),
  recipients: intents.map((i) => i.recipient), amounts: intents.map((i) => i.amount), nonces: intents.map((i) => i.nonce),
  deadlines: intents.map((i) => i.deadline),
  pqMessages: intents.map((i) => toHex(encodePqAuthorizationMessage(i))),
  eip712Digests: intents.map((i) => withdrawalEip712Digest(i)),
});
// ---- 4. On-chain registry cross-check keys: ACVP keyGen tc 6..10 public keys + TS-prepared blobs
const regKeys = load('ML-DSA-keyGen-FIPS204.json')[0].tests.slice(5, 10).map((t: any) => h(t.pk));
write('registry_keys.json', { publicKeys: regKeys.map(toHex), blobs: regKeys.map((pk: Uint8Array) => toHex(prepareVerifierKeyBlob(pk))) });
console.log(`fixtures: ${cases.length} on-chain ACVP/engine cases, ${intents.length} auth vectors, interop signature`);
