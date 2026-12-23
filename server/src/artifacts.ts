import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Abi, Hex } from 'viem';

const OUT = fileURLToPath(new URL('../../contracts/out/', import.meta.url));

export function artifact(file: string, name: string): { abi: Abi; bytecode: Hex } {
  const j = JSON.parse(readFileSync(`${OUT}${file}/${name}.json`, 'utf8'));
  return { abi: j.abi, bytecode: j.bytecode.object };
}

export const treasuryArtifact = () => artifact('QuantumTreasuryPlus.sol', 'QuantumTreasuryPlus');
export const factoryArtifact = () => artifact('QuantumTreasuryPlusFactory.sol', 'QuantumTreasuryPlusFactory');
export const registryArtifact = () => artifact('QyronKeyRegistry.sol', 'QyronKeyRegistry');
export const verifierArtifact = () => artifact('MLDSA44Verifier.sol', 'MLDSA44Verifier');

export function helperRuntime(): Hex {
  const p = fileURLToPath(new URL('../../contracts/helpers/f1600_170.hex', import.meta.url));
  return `0x${readFileSync(p, 'utf8').trim()}`;
}
