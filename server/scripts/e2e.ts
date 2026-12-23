// Full Treasury+ lifecycle on a local anvil: create, deposit, allowance, agent spend, guardian freeze,
// unfreeze, revoke, withdraw, plus the refusals that must happen.
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, http, parseEther, getContract, type Address, type Hex, BaseError, ContractFunctionRevertedError } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { foundry } from 'viem/chains';
import { generateKeyPair } from '../../crypto/src/index.ts';
import { factoryArtifact, treasuryArtifact } from '../src/artifacts.ts';
import { dualSign, registrationPop, sortRecipients } from '../src/ops.ts';

const dep = JSON.parse(readFileSync(new URL('../../deployments/31337.json', import.meta.url), 'utf8'));
const RPC = dep.rpc as string;
// anvil well-known dev keys (local chain only)
const K = [
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
  '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a',
  '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6',
] as const;
const owner = privateKeyToAccount(K[0]), agent = privateKeyToAccount(K[1]), guardian = privateKeyToAccount(K[2]);
const RECIPIENT: Address = '0x000000000000000000000000000000000000bEEF';
const pub = createPublicClient({ chain: foundry, transport: http(RPC) });
const w = (a: typeof owner) => createWalletClient({ chain: foundry, transport: http(RPC), account: a });
const TA = treasuryArtifact().abi, FA = factoryArtifact().abi;

let pass = 0;
const ok = (m: string) => { pass++; console.log(`  ok  ${m}`); };
async function send(acct: typeof owner, address: Address, abi: any, functionName: string, args: any[], value?: bigint) {
  const { request } = await pub.simulateContract({ account: acct, address, abi, functionName, args, value, gas: 30_000_000n });
  const hash = await w(acct).writeContract(request);
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error(`${functionName} reverted`);
  return r;
}
async function mustRevert(label: string, errName: string, p: Promise<unknown>) {
  try { await p; } catch (e) {
    const rev = e instanceof BaseError ? e.walk((x) => x instanceof ContractFunctionRevertedError) : null;
    const name = (rev as ContractFunctionRevertedError | null)?.data?.errorName;
    if (name === errName) return ok(`${label} refused (${errName})`);
    throw new Error(`${label}: expected ${errName}, got ${name ?? (e as Error).message.slice(0, 200)}`);
  }
  throw new Error(`${label}: expected revert ${errName}, but it succeeded`);
}
const now = async () => (await pub.getBlock()).timestamp;

const chainId = BigInt(await pub.getChainId());
const kp = generateKeyPair();
const index = BigInt(((await pub.readContract({ address: dep.factory, abi: FA, functionName: 'treasuriesOf', args: [owner.address] })) as Address[]).length);
const pop = registrationPop(kp.seed, kp.publicKey, chainId, dep.factory, owner.address, index);
const rc = await send(owner, dep.factory, FA, 'createTreasury', [`0x${Buffer.from(kp.publicKey).toString('hex')}`, pop]);
const list = (await pub.readContract({ address: dep.factory, abi: FA, functionName: 'treasuriesOf', args: [owner.address] })) as Address[];
const T = list[list.length - 1]!;
ok(`treasury created ${T} (gas ${rc.gasUsed})`);
const t = getContract({ address: T, abi: TA, client: pub });

await mustRevert('deposit from a stranger', 'NotOwner', send(agent, T, TA, 'depositETH', [], parseEther('0.1')));
await send(owner, T, TA, 'depositETH', [], parseEther('0.5'));
ok(`deposit 0.5 ETH, balance ${await t.read.balanceOf(['0x0000000000000000000000000000000000000000'])}`);
await mustRevert('deposit over the cap', 'CapExceeded', send(owner, T, TA, 'depositETH', [], parseEther('0.6')));

const ctx = async () => ({ chainId, treasury: T, nonce: (await t.read.nonce()) as bigint, deadline: (await now()) + 600n });
const ownerSigner = { signTypedData: (td: any) => owner.signTypedData(td) };
const call = async (op: any, seed = kp.seed, from = owner) => {
  const s = await dualSign(op, seed, ownerSigner);
  return send(from, T, TA, s.fn, [s.struct, s.ecdsa, s.pq]);
};

const allowanceOp = async () => ({
  ...(await ctx()), kind: 'SetAllowance' as const, allowanceId: 0n, agent: agent.address,
  asset: '0x0000000000000000000000000000000000000000' as Address,
  maxPerTx: parseEther('0.05'), periodCap: parseEther('0.08'), periodSeconds: 86400n, totalCap: parseEther('0.2'),
  expiry: (await now()) + 7n * 86400n, recipients: sortRecipients([RECIPIENT]),
});
await mustRevert('allowance signed with a wrong PQ key', 'InvalidPostQuantumSignature', call(await allowanceOp(), generateKeyPair().seed));
{
  const op = await allowanceOp();
  const s = await dualSign(op, kp.seed, { signTypedData: (td: any) => agent.signTypedData(td) });
  await mustRevert('allowance with a wrong ECDSA signer', 'InvalidClassicalSignature', send(owner, T, TA, s.fn, [s.struct, s.ecdsa, s.pq]));
}
await call(await allowanceOp());
ok('allowance 0 set with ECDSA + ML-DSA-44');

await send(agent, T, TA, 'agentSpend', [0n, RECIPIENT, parseEther('0.05')]);
ok(`agent spent 0.05 ETH, recipient has ${await pub.getBalance({ address: RECIPIENT })}`);
await mustRevert('agent over per-tx cap', 'PerTxCapExceeded', send(agent, T, TA, 'agentSpend', [0n, RECIPIENT, parseEther('0.06')]));
await mustRevert('agent over period cap', 'PeriodCapExceeded', send(agent, T, TA, 'agentSpend', [0n, RECIPIENT, parseEther('0.04')]));
await mustRevert('agent to a non-listed recipient', 'BadRecipient', send(agent, T, TA, 'agentSpend', [0n, guardian.address, parseEther('0.01')]));
await mustRevert('stranger calling agentSpend', 'NotAgent', send(guardian, T, TA, 'agentSpend', [0n, RECIPIENT, parseEther('0.01')]));
ok(`spendable now ${await t.read.spendable([0n])}`);

await call({ ...(await ctx()), kind: 'SetGuardian', guardian: guardian.address });
ok('guardian set');
await send(guardian, T, TA, 'freeze', []);
ok(`guardian froze the treasury (epoch ${await t.read.freezeEpoch()})`);
await mustRevert('agent spend while frozen', 'TreasuryFrozen', send(agent, T, TA, 'agentSpend', [0n, RECIPIENT, parseEther('0.01')]));
await call({ ...(await ctx()), kind: 'Unfreeze', freezeEpoch: (await t.read.freezeEpoch()) as bigint });
ok('owner unfroze with both signatures');

await send(owner, T, TA, 'revokeAllowance', [0n]);
ok('allowance revoked');
await mustRevert('agent spend after revoke', 'AllowanceRevokedError', send(agent, T, TA, 'agentSpend', [0n, RECIPIENT, parseEther('0.01')]));

const bal = (await t.read.balanceOf(['0x0000000000000000000000000000000000000000'])) as bigint;
const stale = await ctx();
await call({ ...stale, kind: 'Withdraw', asset: '0x0000000000000000000000000000000000000000', recipient: owner.address, amount: bal });
ok(`owner withdrew ${bal} wei with both signatures`);
await send(owner, T, TA, 'depositETH', [], parseEther('0.01'));
await mustRevert('replayed withdraw nonce', 'BadNonce', call({ ...stale, kind: 'Withdraw', asset: '0x0000000000000000000000000000000000000000', recipient: owner.address, amount: 1n }));

console.log(`\n${pass} checks passed`);
