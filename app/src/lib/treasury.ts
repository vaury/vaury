import { getAddress, parseEther, toHex, zeroAddress, BaseError, ContractFunctionRevertedError, type Address, type Hex } from 'viem';
import {
  encodeTreasuryRegistrationMessage, publicKeyFingerprint, signMessage, signTreasuryPq, treasuryTypedData,
  type PqKeyPair, type TreasuryOperation,
} from '../../../crypto/src/index.ts';
import TREASURY_ABI from '../abi/QuantumTreasuryPlus.json';
import FACTORY_ABI from '../abi/QuantumTreasuryPlusFactory.json';
import { CHAIN_ID } from './config.ts';
import { ensureChain, publicClient, walletClient } from './wallet.ts';

export const TA = TREASURY_ABI as any;
export const FA = FACTORY_ABI as any;
export const NATIVE = zeroAddress;

const ERRORS: Record<string, string> = {
  NotOwner: 'Only the owner wallet can do this.', NotAuthorized: 'Only the owner or guardian can do this.', NotAgent: 'This wallet is not the agent of that allowance.',
  ZeroAmount: 'Amount must be above zero.', CapExceeded: 'This would go over the treasury deposit cap.', BadNonce: 'The signed nonce is stale. Try again.',
  Expired: 'The signature deadline passed. Try again.', BadRecipient: 'That recipient is not allowed.', InsufficientBalance: 'Not enough ETH in the treasury.',
  InvalidClassicalSignature: 'The wallet signature does not match the owner.', InvalidPostQuantumSignature: 'The post-quantum signature does not match this treasury key.',
  InvalidAllowance: 'Those allowance settings are not valid.', UnknownAllowance: 'That allowance does not exist.', AllowanceRevokedError: 'That allowance is revoked.',
  AllowanceExpired: 'That allowance has expired.', TreasuryFrozen: 'The treasury is frozen. Agent spending is blocked.', NotFrozen: 'The treasury is not frozen.',
  BadFreezeEpoch: 'The freeze changed. Reload and try again.', PerTxCapExceeded: 'Above the per-transaction limit.', PeriodCapExceeded: 'Above the period limit.',
  TotalCapExceeded: 'Above the lifetime limit.', InvalidGuardian: 'That address cannot be the guardian.', DirectTransferRejected: 'Use Deposit; plain transfers are refused.',
  InvalidProofOfPossession: 'The post-quantum key proof failed.', MainnetLimitExceeded: 'Above the mainnet limit.',
};
export function explain(e: unknown): string {
  if (e instanceof BaseError) {
    const rev = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    const n = rev?.data?.errorName;
    if (n) return ERRORS[n] ?? n;
    if (/User rejected|denied/i.test(e.message)) return 'You cancelled it in your wallet.';
    return e.shortMessage;
  }
  return (e as Error)?.message ?? String(e);
}

async function write(address: Address, abi: any, functionName: string, args: unknown[] = [], value?: bigint) {
  await ensureChain();
  const w = walletClient();
  const { request } = await publicClient.simulateContract({ account: w.account!, address, abi, functionName, args, value });
  const hash = await w.writeContract(request as any);
  const r = await publicClient.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error('The transaction failed on chain.');
  return r;
}

export async function treasuriesOf(factory: Address, owner: Address) {
  return (await publicClient.readContract({ address: factory, abi: FA, functionName: 'treasuriesOf', args: [owner] })) as Address[];
}

export async function createTreasury(factory: Address, kp: PqKeyPair) {
  const owner = walletClient().account!.address;
  const index = BigInt((await treasuriesOf(factory, owner)).length);
  const msg = encodeTreasuryRegistrationMessage({ chainId: BigInt(CHAIN_ID), factory, owner, pkFingerprint: publicKeyFingerprint(kp.publicKey), index });
  const pop = toHex(signMessage(kp.seed, msg));
  const r = await write(factory, FA, 'createTreasury', [toHex(kp.publicKey), pop]);
  const list = await treasuriesOf(factory, owner);
  return { address: list[list.length - 1]!, tx: r.transactionHash };
}

export const deposit = (t: Address, eth: string) => write(t, TA, 'depositETH', [], parseEther(eth));
export const revoke = (t: Address, id: number) => write(t, TA, 'revokeAllowance', [BigInt(id)]);
export const freeze = (t: Address) => write(t, TA, 'freeze');
export const agentSpend = (t: Address, id: number, to: Address, eth: string) => write(t, TA, 'agentSpend', [BigInt(id), getAddress(to), parseEther(eth)]);

type OpInput =
  | { kind: 'Withdraw'; asset: Address; recipient: Address; amount: bigint }
  | { kind: 'SetAllowance'; allowanceId: bigint; agent: Address; asset: Address; maxPerTx: bigint; periodCap: bigint; periodSeconds: bigint; totalCap: bigint; expiry: bigint; recipients: Address[] }
  | { kind: 'SetGuardian'; guardian: Address }
  | { kind: 'Unfreeze'; freezeEpoch: bigint };
const FN = { Withdraw: 'withdraw', SetAllowance: 'setAllowance', SetGuardian: 'setGuardian', Unfreeze: 'unfreeze' } as const;

/** Builds the operation, asks the wallet for the EIP-712 signature, signs it with ML-DSA-44 in this tab and sends it. */
export async function ownerOp(treasury: Address, seed: Uint8Array, input: OpInput) {
  const nonce = (await publicClient.readContract({ address: treasury, abi: TA, functionName: 'nonce' })) as bigint;
  const now = (await publicClient.getBlock()).timestamp;
  const op = { ...input, chainId: BigInt(CHAIN_ID), treasury, nonce, deadline: now + 600n } as TreasuryOperation;
  const td = treasuryTypedData(op);
  await ensureChain();
  const w = walletClient();
  const ecdsa = (await w.signTypedData({ account: w.account!, ...(td as any) })) as Hex;
  const pq = toHex(signTreasuryPq(seed, op));
  return write(treasury, TA, FN[input.kind], [td.message, ecdsa, pq]);
}

export const sortRecipients = (rs: string[]) =>
  [...new Set(rs.map((r) => getAddress(r.trim().toLowerCase())))].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
