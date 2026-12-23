import { createPublicClient, http, fallback, getAddress, zeroAddress, type Address, defineChain } from 'viem';
import { config } from './config.ts';
import { factoryArtifact, treasuryArtifact } from './artifacts.ts';

export const chain = defineChain({
  id: config.chainId,
  name: config.chainId === 4663 ? 'Robinhood Chain' : 'Local',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [config.rpc] } },
});
const rpcs = [config.rpc, ...(process.env.RPC_FALLBACKS ?? '').split(',').map((s) => s.trim()).filter(Boolean)];
export const pub = createPublicClient({ chain, transport: fallback(rpcs.map((u) => http(u, { retryCount: 2, retryDelay: 400, timeout: 20_000 }))) });
export const TREASURY_ABI = treasuryArtifact().abi;
export const FACTORY_ABI = factoryArtifact().abi;
export const NATIVE = zeroAddress;

export type AllowanceView = {
  id: number; agent: Address; asset: Address; revoked: boolean; maxPerTx: string; periodCap: string; periodSeconds: number;
  totalCap: string; expiry: number; periodStart: number; spentInPeriod: string; spentTotal: string; recipients: Address[];
  spendable: string; status: 'active' | 'revoked' | 'expired' | 'frozen' | 'exhausted';
};

export async function isTreasury(addr: string): Promise<boolean> {
  try {
    return (await pub.readContract({ address: config.factory, abi: FACTORY_ABI, functionName: 'isTreasury', args: [getAddress(addr)] })) as boolean;
  } catch { return false; }
}

export async function readTreasury(addr: string) {
  const address = getAddress(addr);
  const r = (functionName: string, args: unknown[] = []) => pub.readContract({ address, abi: TREASURY_ABI, functionName, args }) as Promise<any>;
  const [owner, guardian, frozen, freezeEpoch, nonce, allowanceCount, balance, ethCap, pkFingerprint, block] = await Promise.all([
    r('owner'), r('guardian'), r('frozen'), r('freezeEpoch'), r('nonce'), r('allowanceCount'), r('balanceOf', [NATIVE]), r('ethCap'), r('pkFingerprint'),
    pub.getBlock(),
  ]);
  const now = Number(block.timestamp);
  const allowances: AllowanceView[] = [];
  for (let i = 0; i < Number(allowanceCount); i++) {
    const [a, sp] = await Promise.all([r('getAllowance', [BigInt(i)]), r('spendable', [BigInt(i)])]);
    const expired = now > Number(a.expiry);
    const status = a.revoked ? 'revoked' : expired ? 'expired' : frozen ? 'frozen' : sp === 0n ? 'exhausted' : 'active';
    allowances.push({
      id: i, agent: a.agent, asset: a.asset, revoked: a.revoked, maxPerTx: a.maxPerTx.toString(), periodCap: a.periodCap.toString(),
      periodSeconds: Number(a.periodSeconds), totalCap: a.totalCap.toString(), expiry: Number(a.expiry), periodStart: Number(a.periodStart),
      spentInPeriod: a.spentInPeriod.toString(), spentTotal: a.spentTotal.toString(), recipients: [...a.recipients], spendable: sp.toString(), status,
    });
  }
  return {
    address, owner: owner as Address, guardian: guardian as Address, frozen: frozen as boolean, freezeEpoch: Number(freezeEpoch),
    nonce: nonce.toString(), balance: balance.toString(), ethCap: ethCap.toString(), pkFingerprint, allowances, chainTime: now,
  };
}
