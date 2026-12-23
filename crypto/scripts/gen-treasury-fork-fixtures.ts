// ML-DSA-44 fixtures for contracts/test/v2/TreasuryMainnetFork.t.sol: a READ-ONLY fork of Robinhood Chain (4663).
// Nothing is broadcast. Same deterministic test keys as gen-treasury-fixtures.ts (public test values, never real keys).
// Times are relative to generation (valid ~180 days); regenerate when the fork test reports expired fixtures.
import { writeFileSync } from 'node:fs';
import { getContractAddress, keccak256, parseEther, zeroAddress, type Address } from 'viem';
import { privateKeyToAddress } from 'viem/accounts';
import { encodeTreasuryPqMessage, encodeTreasuryRegistrationMessage, keyPairFromSeed, signMessage, toHex, treasuryStructHash, type TreasuryOperation } from '../src/index.js';

const CHAIN_ID = 4663n;
const TFACTORY: Address = '0xfac7000000000000000000000000000000000003';
const R1: Address = '0x000000000000000000000000000000000000beef';
const pad = (k: number) => `0x${k.toString(16).padStart(64, '0')}` as const;
const ALICE = privateKeyToAddress(pad(0xa11ce));
const AGENT = privateKeyToAddress(pad(0xa9e47));
const keyA = keyPairFromSeed(new Uint8Array(32).fill(0x0a));
const T0 = getContractAddress({ from: TFACTORY, nonce: 1000n });
const GENERATED = BigInt(Math.floor(Date.now() / 1000));
const EXPIRY = GENERATED + 180n * 86_400n;
const DEADLINE = EXPIRY;
const sign = (m: Uint8Array) => toHex(signMessage(keyA.seed, m, { deterministic: true }));
const ctx = (nonce: bigint) => ({ chainId: CHAIN_ID, treasury: T0, nonce, deadline: DEADLINE });
const allowance: TreasuryOperation = { ...ctx(0n), kind: 'SetAllowance', allowanceId: 0n, agent: AGENT, asset: zeroAddress,
  maxPerTx: parseEther('0.0002'), periodCap: parseEther('0.0005'), periodSeconds: 86_400n, totalCap: parseEther('0.001'), expiry: EXPIRY, recipients: [R1] };
const withdraw: TreasuryOperation = { ...ctx(1n), kind: 'Withdraw', asset: zeroAddress, recipient: R1, amount: parseEther('0.0008') };
const out = {
  note: 'Fork-test fixtures for chain 4663 (read-only fork). Public test keys only.',
  generatedAt: GENERATED.toString(), expiry: EXPIRY.toString(), deadline: DEADLINE.toString(),
  addresses: { TFACTORY, ALICE, AGENT, R1, T0 },
  pkA: toHex(keyA.publicKey),
  popT0: sign(encodeTreasuryRegistrationMessage({ chainId: CHAIN_ID, factory: TFACTORY, owner: ALICE, pkFingerprint: keccak256(toHex(keyA.publicKey)), index: 0n })),
  allowance: { structHash: treasuryStructHash(allowance), sig: sign(encodeTreasuryPqMessage(allowance)) },
  withdraw: { structHash: treasuryStructHash(withdraw), sig: sign(encodeTreasuryPqMessage(withdraw)) },
};
writeFileSync(new URL('../../qyron-contracts/test/fixtures/treasury.4663.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log('wrote contracts/test/fixtures/treasury.4663.json');
