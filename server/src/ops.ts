// Builds the dual-signed owner operations for Treasury+. Shared by the e2e test, the server and (copied) the web app.
import { getAddress, toHex, type Address, type Hex, type LocalAccount, type WalletClient } from 'viem';
import {
  encodeTreasuryRegistrationMessage, publicKeyFingerprint, signMessage, signTreasuryPq, treasuryTypedData,
  type TreasuryOperation,
} from '../../crypto/src/index.ts';

export type OwnerSigner = { signTypedData: (td: any) => Promise<Hex> };

export function registrationPop(seed: Uint8Array, publicKey: Uint8Array, chainId: bigint, factory: Address, owner: Address, index: bigint): Hex {
  const msg = encodeTreasuryRegistrationMessage({ chainId, factory, owner, pkFingerprint: publicKeyFingerprint(publicKey), index });
  return toHex(signMessage(seed, msg));
}

/** Returns [struct, ecdsaSig, pqSig] ready for the contract call that matches op.kind. */
export async function dualSign(op: TreasuryOperation, seed: Uint8Array, signer: OwnerSigner) {
  const td = treasuryTypedData(op);
  const ecdsa = await signer.signTypedData(td);
  const pq = toHex(signTreasuryPq(seed, op));
  return { struct: td.message, ecdsa, pq, fn: FN[op.kind] };
}

const FN = { Withdraw: 'withdraw', SetAllowance: 'setAllowance', SetGuardian: 'setGuardian', AddAsset: 'addAsset', Unfreeze: 'unfreeze' } as const;

export const sortRecipients = (rs: Address[]) =>
  [...new Set(rs.map((r) => getAddress(r)))].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
