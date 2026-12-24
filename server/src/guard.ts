// Guard: advisory policy check for an agent spend. It reads the chain, simulates the exact call and applies the
// owner's off-chain policy. It cannot block a direct on-chain call; only the contract's allowance limits bind those.
import { BaseError, ContractFunctionRevertedError, formatEther, getAddress, isAddress, type Address } from 'viem';
import { z } from 'zod';
import { db } from './db.ts';
import { pub, readTreasury, TREASURY_ABI } from './chain.ts';
import { lockOf } from './sentinel.ts';

export const policySchema = z.object({
  maxShareOfBalancePct: z.number().min(1).max(100).default(100),
  denyRecipients: z.array(z.string().refine(isAddress)).max(100).default([]),
  labels: z.record(z.string(), z.string().max(40)).default({}),
  requireLabeledRecipient: z.boolean().default(false),
  allowedHoursUtc: z.tuple([z.number().int().min(0).max(23), z.number().int().min(1).max(24)]).nullable().default(null),
  maxSpendsPerHour: z.number().int().min(1).max(1000).nullable().default(null),
});
export type Policy = z.infer<typeof policySchema>;

export function getPolicy(treasury: string): Policy {
  const row = db.prepare('SELECT policy FROM guard_policies WHERE treasury = ?').get(treasury.toLowerCase()) as { policy: string } | undefined;
  return policySchema.parse(row ? JSON.parse(row.policy) : {});
}
export function setPolicy(treasury: string, p: Policy) {
  db.prepare('INSERT INTO guard_policies (treasury, policy, updated) VALUES (?, ?, ?) ON CONFLICT(treasury) DO UPDATE SET policy = excluded.policy, updated = excluded.updated')
    .run(treasury.toLowerCase(), JSON.stringify(p), Date.now());
}

export const evalInput = z.object({
  treasury: z.string().refine(isAddress),
  allowanceId: z.coerce.number().int().min(0),
  recipient: z.string().refine(isAddress),
  amountWei: z.string().regex(/^[0-9]{1,78}$/),
  agent: z.string().refine(isAddress).optional(),
});
export type EvalInput = z.infer<typeof evalInput>;
type Reason = { level: 'deny' | 'warn' | 'info'; code: string; message: string };

export async function evaluate(input: EvalInput, source: string) {
  const reasons: Reason[] = [];
  const t = await readTreasury(input.treasury);
  const amount = BigInt(input.amountWei);
  const recipient = getAddress(input.recipient);
  const a = t.allowances[input.allowanceId];
  const policy = getPolicy(t.address);
  const lock = lockOf(t.address);

  if (lock) reasons.push({ level: 'deny', code: 'SENTINEL_LOCK', message: `Emergency stop is on: ${lock.reason}. Only the owner can clear it.` });
  if (!a) {
    reasons.push({ level: 'deny', code: 'UNKNOWN_ALLOWANCE', message: `Allowance ${input.allowanceId} does not exist on this treasury.` });
  } else {
    const agent = getAddress(input.agent ?? a.agent);
    if (agent !== a.agent) reasons.push({ level: 'deny', code: 'NOT_AGENT', message: 'That wallet is not the agent of this allowance.' });
    if (a.status !== 'active') reasons.push({ level: 'deny', code: `ALLOWANCE_${a.status.toUpperCase()}`, message: `The allowance is ${a.status}.` });
    if (!a.recipients.map((r) => r.toLowerCase()).includes(recipient.toLowerCase()))
      reasons.push({ level: 'deny', code: 'RECIPIENT_NOT_LISTED', message: 'The recipient is not on the allowance list.' });
    if (amount === 0n) reasons.push({ level: 'deny', code: 'ZERO_AMOUNT', message: 'Amount is zero.' });
    if (amount > BigInt(a.spendable)) reasons.push({ level: 'deny', code: 'OVER_SPENDABLE', message: `Amount is above what the allowance can spend now (${formatEther(BigInt(a.spendable))} ETH).` });

    // the exact call, simulated against the latest block from the agent's address
    try {
      await pub.simulateContract({ account: agent, address: t.address, abi: TREASURY_ABI, functionName: 'agentSpend', args: [BigInt(input.allowanceId), recipient, amount] });
      reasons.push({ level: 'info', code: 'SIMULATION_OK', message: 'The call passes on chain right now.' });
    } catch (e) {
      const rev = e instanceof BaseError ? (e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null) : null;
      reasons.push({ level: 'deny', code: 'SIMULATION_REVERTS', message: `The contract would refuse it: ${({ PerTxCapExceeded: 'above the per-transaction limit', PeriodCapExceeded: 'above the period limit', TotalCapExceeded: 'above the lifetime limit', BadRecipient: 'recipient not allowed', TreasuryFrozen: 'the treasury is frozen', AllowanceExpired: 'the allowance expired', AllowanceRevokedError: 'the allowance is revoked', InsufficientBalance: 'not enough ETH in the treasury', NotAgent: 'not the agent wallet' } as Record<string, string>)[rev?.data?.errorName ?? ''] ?? rev?.data?.errorName ?? 'reverted'}.` });
    }
  }

  // owner policy (off-chain, advisory)
  const bal = BigInt(t.balance);
  if (bal > 0n && amount * 100n > bal * BigInt(policy.maxShareOfBalancePct))
    reasons.push({ level: 'deny', code: 'POLICY_BALANCE_SHARE', message: `Above ${policy.maxShareOfBalancePct}% of the treasury balance.` });
  if (policy.denyRecipients.map((r) => r.toLowerCase()).includes(recipient.toLowerCase()))
    reasons.push({ level: 'deny', code: 'POLICY_DENIED_RECIPIENT', message: 'The owner blocked this recipient.' });
  const label = Object.entries(policy.labels).find(([k]) => k.toLowerCase() === recipient.toLowerCase())?.[1];
  if (policy.requireLabeledRecipient && !label) reasons.push({ level: 'deny', code: 'POLICY_UNLABELED', message: 'The owner only allows labeled recipients.' });
  if (label) reasons.push({ level: 'info', code: 'RECIPIENT_LABEL', message: `Recipient: ${label}.` });
  if (policy.allowedHoursUtc) {
    const h = new Date().getUTCHours();
    const [s, e] = policy.allowedHoursUtc;
    if (!(h >= s && h < e)) reasons.push({ level: 'deny', code: 'POLICY_HOURS', message: `Spends are allowed ${s}:00-${e}:00 UTC only.` });
  }
  if (policy.maxSpendsPerHour) {
    const n = (db.prepare("SELECT COUNT(*) n FROM events WHERE treasury = ? AND name = 'AgentSpent' AND ts > ?").get(t.address.toLowerCase(), Math.floor(Date.now() / 1000) - 3600) as { n: number }).n;
    if (n >= policy.maxSpendsPerHour) reasons.push({ level: 'deny', code: 'POLICY_RATE', message: `Already ${n} spends in the last hour (limit ${policy.maxSpendsPerHour}).` });
  }
  if (bal > 0n && amount * 4n > bal) reasons.push({ level: 'warn', code: 'LARGE_SHARE', message: 'More than a quarter of the treasury balance.' });

  const verdict = reasons.some((r) => r.level === 'deny') ? 'deny' : reasons.some((r) => r.level === 'warn') ? 'warn' : 'allow';
  db.prepare('INSERT INTO guard_checks (treasury, ts, verdict, input, reasons, source) VALUES (?, ?, ?, ?, ?, ?)')
    .run(t.address.toLowerCase(), Date.now(), verdict, JSON.stringify({ ...input, recipient }), JSON.stringify(reasons), source);
  return { verdict, reasons, advisory: true, checkedAt: new Date().toISOString() };
}

export function recentChecks(treasury: string, limit = 50) {
  return (db.prepare('SELECT * FROM guard_checks WHERE treasury = ? ORDER BY ts DESC LIMIT ?').all(treasury.toLowerCase(), limit) as any[])
    .map((r) => ({ id: r.id, ts: r.ts, verdict: r.verdict, input: JSON.parse(r.input), reasons: JSON.parse(r.reasons), source: r.source }));
}

/** True if Guard approved this exact spend in the last 15 minutes (used by Sentinel to flag spends that skipped Guard). */
export function hadApproval(treasury: string, allowanceId: number, recipient: Address, amountWei: string) {
  const rows = db.prepare("SELECT input FROM guard_checks WHERE treasury = ? AND ts > ? AND verdict != 'deny'").all(treasury.toLowerCase(), Date.now() - 15 * 60_000) as { input: string }[];
  return rows.some((r) => {
    const i = JSON.parse(r.input);
    return Number(i.allowanceId) === allowanceId && i.recipient.toLowerCase() === recipient.toLowerCase() && i.amountWei === amountWei;
  });
}
