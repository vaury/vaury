// Deterministic ML-DSA-44 signatures for contracts/test/Vault*.t.sol. The Solidity test world uses
// fixed addresses (see contracts/test/VaultBase.sol); every message is built by the engine's own
// encoders, so these fixtures also re-check TS <-> Solidity encoding inside the vault itself.
import { writeFileSync } from 'node:fs';
import { getContractAddress, keccak256, parseEther, type Address } from 'viem';
import { privateKeyToAddress } from 'viem/accounts';
import {
  encodePqAuthorizationMessage, encodeRegistrationMessage, keyPairFromSeed, signMessage, toHex, type WithdrawalIntent,
} from '../src/index.js';

const CHAIN_ID = 31337n; // Foundry default
const FACTORY: Address = '0xfac7000000000000000000000000000000000001';
const TOKEN: Address = '0x70ce000000000000000000000000000000000002';
const ATTACKER: Address = '0xa77ac00000000000000000000000000000000003';
const RECIPIENT: Address = '0x000000000000000000000000000000000000beef';
const VAULT_NONCE_BASE = 1000n; // test calls vm.setNonce(FACTORY, 1000) before creating vaults
const DEADLINE = 2_000_000_000n;
const pad = (k: number) => `0x${k.toString(16).padStart(64, '0')}` as const;
const ALICE = privateKeyToAddress(pad(0xa11ce));
const BOB = privateKeyToAddress(pad(0xb0b));

const keyA = keyPairFromSeed(new Uint8Array(32).fill(0x0a));
const keyB = keyPairFromSeed(new Uint8Array(32).fill(0x0b));
const keyC = keyPairFromSeed(new Uint8Array(32).fill(0x0c));
const fp = (pk: Uint8Array) => keccak256(toHex(pk));
const vaultAt = (i: number) => getContractAddress({ from: FACTORY, nonce: VAULT_NONCE_BASE + BigInt(i) });
const V0 = vaultAt(0), V1 = vaultAt(1), V2 = vaultAt(2); // alice/keyA idx0, bob/keyB idx0, alice/keyA idx1

const reg = (owner: Address, pk: Uint8Array, index: bigint) =>
  encodeRegistrationMessage({ chainId: CHAIN_ID, factory: FACTORY, owner, pkFingerprint: fp(pk), vaultIndex: index });
const PFACTORY: Address = '0xfac7000000000000000000000000000000000002'; // public factory, also nonce 1000
const CAROL = privateKeyToAddress(pad(0xca401));
const P0 = getContractAddress({ from: PFACTORY, nonce: VAULT_NONCE_BASE }); // carol/keyC idx0
const P1 = getContractAddress({ from: PFACTORY, nonce: VAULT_NONCE_BASE + 1n }); // alice/keyA idx0
const SMALL = parseEther('0.0001'); // Phase 8/9 E2E principal, under the 0.001 ETH cap
const regP = (owner: Address, pk: Uint8Array, index: bigint) =>
  encodeRegistrationMessage({ chainId: CHAIN_ID, factory: PFACTORY, owner, pkFingerprint: fp(pk), vaultIndex: index });
const sign = (seed: Uint8Array, m: Uint8Array) => toHex(signMessage(seed, m, { deterministic: true }));
const w = (vault: Address, o: Partial<WithdrawalIntent>): WithdrawalIntent => ({
  chainId: CHAIN_ID, vault, asset: '0x0000000000000000000000000000000000000000', recipient: RECIPIENT,
  amount: parseEther('1'), nonce: 0n, deadline: DEADLINE, ...o,
});
const pq = (seed: Uint8Array, i: WithdrawalIntent) => ({
  asset: i.asset, recipient: i.recipient, amount: i.amount.toString(), nonce: i.nonce.toString(), deadline: i.deadline.toString(),
  sig: sign(seed, encodePqAuthorizationMessage(i)),
});

const out = {
  addresses: { FACTORY, TOKEN, ATTACKER, RECIPIENT, ALICE, BOB, V0, V1, V2 },
  pkA: toHex(keyA.publicKey), pkB: toHex(keyB.publicKey),
  popAlice0: sign(keyA.seed, reg(ALICE, keyA.publicKey, 0n)),
  popBob0: sign(keyB.seed, reg(BOB, keyB.publicKey, 0n)),
  popAlice1: sign(keyA.seed, reg(ALICE, keyA.publicKey, 1n)),
  pkC: toHex(keyC.publicKey),
  popAlice2KeyC: sign(keyC.seed, reg(ALICE, keyC.publicKey, 2n)),
  popAlice2KeyA: sign(keyA.seed, reg(ALICE, keyA.publicKey, 2n)),
  popAlice0WithKeyB: sign(keyB.seed, reg(ALICE, keyB.publicKey, 0n)),
  // V0 ETH sequence: nonces 0..9, 0.1 ETH each to RECIPIENT (also drives the invariant handler)
  v0EthSeq: Array.from({ length: 10 }, (_, n) => pq(keyA.seed, w(V0, { amount: parseEther('0.1'), nonce: BigInt(n) }))),
  v0Eth1: pq(keyA.seed, w(V0, {})),
  v0EthChain1: pq(keyA.seed, { ...w(V0, {}), chainId: 1n }),
  v0Token: pq(keyA.seed, w(V0, { asset: TOKEN, amount: parseEther('100') })),
  v0EthToAttacker: pq(keyA.seed, w(V0, { recipient: ATTACKER })),
  v0EthKeyB: pq(keyB.seed, w(V0, {})), // right intent, wrong PQ key
  v1Eth1: pq(keyB.seed, w(V1, {})),
  v2Eth1: pq(keyA.seed, w(V2, {})),
  // Phase 9 public factory (contracts/test/PublicFactory.t.sol): carol is NOT an alpha creator.
  public: {
    PFACTORY, CAROL, P0, P1,
    popCarol0: sign(keyC.seed, regP(CAROL, keyC.publicKey, 0n)),
    popAlice0: sign(keyA.seed, regP(ALICE, keyA.publicKey, 0n)), // same key as alpha V0, shared blob
    p0Eth: pq(keyC.seed, w(P0, { amount: SMALL })),
    p0EthChain1: pq(keyC.seed, { ...w(P0, { amount: SMALL }), chainId: 1n }),
    p0EthKeyA: pq(keyA.seed, w(P0, { amount: SMALL })), // right intent, wrong PQ key
    v0EthSmall: pq(keyA.seed, w(V0, { amount: SMALL })), // alpha V0 intent, replayed on P1 (same owner + key)
  },
};
writeFileSync(new URL('../../qyron-contracts/test/fixtures/vault.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log('vault fixtures:', Object.keys(out).length, 'entries; V0', V0);
