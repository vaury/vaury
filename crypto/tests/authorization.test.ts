import { describe, expect, it } from 'vitest';
import { keccak256, recoverTypedDataAddress, toHex as vHex, zeroAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  encodePqAuthorizationMessage, keyPairFromSeed, signWithdrawalPq, verifyWithdrawalPq, withdrawalEip712Digest,
  withdrawalTypedData, PQ_AUTH_DOMAIN_TAG, toHex, fromHex, signMessage, verifySignature, type WithdrawalIntent, QyronCryptoError,
} from '../src/index.js';

export const BASE: WithdrawalIntent = {
  chainId: 4663n,
  vault: '0x1111111111111111111111111111111111111111',
  asset: zeroAddress,
  recipient: '0x2222222222222222222222222222222222222222',
  amount: 10n ** 15n,
  nonce: 0n,
  deadline: 1_800_000_000n,
};
const kp = keyPairFromSeed(new Uint8Array(32).fill(9));
const MUTATIONS: [string, Partial<WithdrawalIntent>][] = [
  ['chainId', { chainId: 1n }],
  ['vault', { vault: '0x1111111111111111111111111111111111111112' }],
  ['asset', { asset: '0x3333333333333333333333333333333333333333' }],
  ['recipient', { recipient: '0x2222222222222222222222222222222222222223' }],
  ['amount', { amount: 10n ** 15n + 1n }],
  ['nonce', { nonce: 1n }],
  ['deadline', { deadline: 1_800_000_001n }],
];

describe('PQ authorization message', () => {
  it('is 320 bytes, deterministic, and starts with the domain tag', () => {
    const a = encodePqAuthorizationMessage(BASE);
    expect(a.length).toBe(320);
    expect(toHex(a)).toBe(toHex(encodePqAuthorizationMessage({ ...BASE })));
    expect(toHex(a.subarray(0, 32))).toBe(PQ_AUTH_DOMAIN_TAG);
    expect(new TextDecoder().decode(a.subarray(0, 25))).toBe('QYRON.QuantumVault.PQAuth');
  });
  it('address case does not change the encoding', () => {
    const lower = { ...BASE, vault: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd' as const };
    const upper = { ...BASE, vault: '0xABCDEFABCDEFABCDEFABCDEFABCDEFABCDEFABCD' as const };
    expect(toHex(encodePqAuthorizationMessage(lower))).toBe(toHex(encodePqAuthorizationMessage(upper)));
  });
  it.each(MUTATIONS)('binds %s: encoding, EIP-712 digest and PQ signature all change', (_f, m) => {
    const mutated = { ...BASE, ...m };
    expect(toHex(encodePqAuthorizationMessage(mutated))).not.toBe(toHex(encodePqAuthorizationMessage(BASE)));
    expect(withdrawalEip712Digest(mutated)).not.toBe(withdrawalEip712Digest(BASE));
    const sig = signWithdrawalPq(kp.seed, BASE);
    expect(verifyWithdrawalPq(kp.publicKey, BASE, sig)).toBe(true);
    expect(verifyWithdrawalPq(kp.publicKey, mutated, sig)).toBe(false);
  });
  it('domain separation: a PQ signature over the EIP-712 digest is not a valid PQ authorization', () => {
    const digestSig = signMessage(kp.seed, fromHex(withdrawalEip712Digest(BASE)));
    expect(verifyWithdrawalPq(kp.publicKey, BASE, digestSig)).toBe(false);
  });
  it('operation word is bound: changing word 2 (operation) breaks verification', () => {
    const m = encodePqAuthorizationMessage(BASE);
    const sig = signMessage(kp.seed, m);
    const other = Uint8Array.from(m); other[95] = 2;
    expect(verifySignature(kp.publicKey, other, sig)).toBe(false);
  });
  it.each([
    ['zero chainId', { chainId: 0n }], ['zero vault', { vault: zeroAddress }], ['zero recipient', { recipient: zeroAddress }],
    ['zero amount', { amount: 0n }], ['amount >= 2^256', { amount: 1n << 256n }], ['negative nonce', { nonce: -1n }],
    ['bad address', { recipient: '0x1234' as `0x${string}` }], ['bad EIP-55 checksum', { recipient: '0x52908400098527886E0F7030069857D2E4169EE7'.replace('E7', 'e7') as `0x${string}` }], ['number not bigint', { amount: 5 as unknown as bigint }],
  ])('rejects invalid intent: %s', (_n, m) => {
    expect(() => encodePqAuthorizationMessage({ ...BASE, ...(m as Partial<WithdrawalIntent>) })).toThrow(QyronCryptoError);
  });
});

describe('EIP-712 (classical half)', () => {
  it('ECDSA signature over typed data recovers the signer and binds the same intent', async () => {
    const acct = privateKeyToAccount(keccak256(vHex('qyron-test-ecdsa')));
    const sig = await acct.signTypedData(withdrawalTypedData(BASE));
    expect(await recoverTypedDataAddress({ ...withdrawalTypedData(BASE), signature: sig })).toBe(acct.address);
    expect(await recoverTypedDataAddress({ ...withdrawalTypedData({ ...BASE, amount: 2n }), signature: sig })).not.toBe(acct.address);
  });
});
