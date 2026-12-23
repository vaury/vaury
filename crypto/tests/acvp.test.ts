// Official NIST ACVP vectors (research/references/acvp, see SOURCE.md) against the signer/verifier
// the engine is built on. Only ML-DSA-44 groups are used.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js';
import { hexToBytes } from '@noble/hashes/utils.js';
import { keyPairFromSeed } from '../src/index.js';

const dir = new URL('./vectors/acvp/', import.meta.url);
const load = (f: string) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')).testGroups.filter((g: any) => g.parameterSet === 'ML-DSA-44');
const h = (s: string | undefined) => hexToBytes(s ?? '');

describe('ACVP ML-DSA-44 keyGen', () => {
  const groups = load('ML-DSA-keyGen-FIPS204.json');
  const tests = groups.flatMap((g: any) => g.tests);
  it('has vectors', () => expect(tests.length).toBe(25));
  it.each(tests.map((t: any) => [t.tcId, t]) as [number, any][])('tcId %i: KeyGen(seed) matches pk and sk; engine seed format agrees', (_id, t: any) => {
    const { publicKey, secretKey } = ml_dsa44.keygen(h(t.seed));
    expect(publicKey).toEqual(h(t.pk));
    expect(secretKey).toEqual(h(t.sk));
    expect(keyPairFromSeed(h(t.seed)).publicKey).toEqual(h(t.pk));
  });
});

describe('ACVP ML-DSA-44 sigGen (signature equality)', () => {
  const cases = load('ML-DSA-sigGen-FIPS204.json')
    .filter((g: any) => (g.signatureInterface === 'external' && g.preHash === 'pure') || (g.signatureInterface === 'internal' && !g.externalMu))
    .flatMap((g: any) => g.tests.map((t: any) => [g.tgId, t.tcId, g.signatureInterface, t]));
  it('has vectors', () => expect(cases.length).toBe(60));
  it.each(cases as any[][] as [any, any, any, any][])('tg %i tc %i (%s)', (_g, _t, iface, t: any) => {
    const extraEntropy = t.rnd ? h(t.rnd) : (false as const);
    const sig = iface === 'external'
      ? ml_dsa44.sign(h(t.message), h(t.sk), { context: h(t.context), extraEntropy })
      : ml_dsa44.internal.sign(h(t.message), h(t.sk), { extraEntropy });
    expect(sig).toEqual(h(t.signature));
  });
});

describe('ACVP ML-DSA-44 sigVer (accept/reject verdicts)', () => {
  const cases = load('ML-DSA-sigVer-FIPS204.json')
    .filter((g: any) => (g.signatureInterface === 'external' && g.preHash === 'pure') || (g.signatureInterface === 'internal' && !g.externalMu))
    .flatMap((g: any) => g.tests.map((t: any) => [g.tgId, t.tcId, t.testPassed, t.reason, g.signatureInterface, t]));
  it('has vectors', () => expect(cases.length).toBe(30));
  it.each(cases as any[][] as [any, any, any, any, any, any][])('tg %i tc %i expect %s (%s)', (_g, _t, pass, _r, iface, t: any) => {
    const ok = iface === 'external'
      ? ml_dsa44.verify(h(t.signature), h(t.message), h(t.pk), { context: h(t.context) })
      : ml_dsa44.internal.verify(h(t.signature), h(t.message), h(t.pk));
    expect(ok).toBe(pass);
  });
});
