// Sentinel: watches indexed events, raises incidents and holds the off-chain emergency stop.
// The emergency stop only makes Guard and the MCP gateway refuse. It does not freeze funds; freezing is an on-chain
// action by the owner or guardian.
import { getAddress, formatEther, type Address } from 'viem';
import { z } from 'zod';
import { db, audit } from './db.ts';
import { config } from './config.ts';
import { onEvent, type IndexedEvent } from './radar.ts';

export const rulesSchema = z.object({
  largeSpendEth: z.string().regex(/^[0-9]*\.?[0-9]+$/).default('0.0005'),
  maxSpendsPerHour: z.number().int().min(1).max(1000).default(10),
  flagSpendsWithoutGuard: z.boolean().default(true),
  autoLockOnCritical: z.boolean().default(false),
  telegramChatId: z.string().regex(/^-?[0-9]{3,20}$/).nullable().default(null),
});
export type Rules = z.infer<typeof rulesSchema>;

export function getRules(treasury: string): Rules {
  const row = db.prepare('SELECT rules FROM sentinel_rules WHERE treasury = ?').get(treasury.toLowerCase()) as { rules: string } | undefined;
  return rulesSchema.parse(row ? JSON.parse(row.rules) : {});
}
export function setRules(treasury: string, r: Rules) {
  db.prepare('INSERT INTO sentinel_rules (treasury, rules, updated) VALUES (?, ?, ?) ON CONFLICT(treasury) DO UPDATE SET rules = excluded.rules, updated = excluded.updated')
    .run(treasury.toLowerCase(), JSON.stringify(r), Date.now());
}

export function lockOf(treasury: string) {
  return db.prepare('SELECT locked_by lockedBy, reason, ts FROM sentinel_locks WHERE treasury = ?').get(treasury.toLowerCase()) as { lockedBy: string; reason: string; ts: number } | undefined;
}
export function lock(treasury: string, by: string, reason: string) {
  db.prepare('INSERT INTO sentinel_locks (treasury, locked_by, reason, ts) VALUES (?, ?, ?, ?) ON CONFLICT(treasury) DO NOTHING').run(treasury.toLowerCase(), by.toLowerCase(), reason, Date.now());
  incident(treasury, 'critical', 'EMERGENCY_STOP', `Emergency stop turned on by ${by}: ${reason}`);
  audit(by, treasury, 'sentinel.lock', { reason });
}
export function recover(treasury: string, by: string) {
  db.prepare('DELETE FROM sentinel_locks WHERE treasury = ?').run(treasury.toLowerCase());
  db.prepare('UPDATE incidents SET resolved = 1 WHERE treasury = ? AND resolved = 0').run(treasury.toLowerCase());
  incident(treasury, 'info', 'RECOVERED', `Owner ${by} cleared the emergency stop.`);
  audit(by, treasury, 'sentinel.recover', {});
}

export function incident(treasury: string, level: 'info' | 'warn' | 'critical', kind: string, message: string, eventId?: string) {
  db.prepare('INSERT INTO incidents (treasury, ts, level, kind, message, event_id) VALUES (?, ?, ?, ?, ?, ?)').run(treasury.toLowerCase(), Date.now(), level, kind, message, eventId ?? null);
  const rules = getRules(treasury);
  if (level !== 'info' && rules.telegramChatId && config.telegramToken) notifyTelegram(rules.telegramChatId, `[${level.toUpperCase()}] ${treasury}\n${message}`);
  if (level === 'critical' && rules.autoLockOnCritical && kind !== 'EMERGENCY_STOP' && !lockOf(treasury)) lock(treasury, 'sentinel', `automatic: ${kind}`);
}

export function incidents(treasury: string, limit = 100) {
  return db.prepare('SELECT id, ts, level, kind, message, event_id eventId, resolved FROM incidents WHERE treasury = ? ORDER BY ts DESC LIMIT ?').all(treasury.toLowerCase(), limit);
}

async function notifyTelegram(chatId: string, text: string) {
  try {
    await fetch(`https://api.telegram.org/bot${config.telegramToken}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chatId, text }),
    });
  } catch { /* best effort */ }
}

let guardCheck: ((t: string, id: number, r: Address, a: string) => boolean) | null = null;
export const setGuardHook = (fn: typeof guardCheck) => { guardCheck = fn; };

function handle(e: IndexedEvent) {
  const rules = getRules(e.treasury);
  const d = e.data as any;
  switch (e.name) {
    case 'AgentSpent': {
      const amount = BigInt(d.amount);
      const large = BigInt(Math.round(Number(rules.largeSpendEth) * 1e18));
      const recent = (db.prepare("SELECT COUNT(*) n FROM events WHERE treasury = ? AND name = 'AgentSpent' AND ts > ?").get(e.treasury, e.ts - 3600) as { n: number }).n;
      if (amount >= large) incident(e.treasury, 'warn', 'LARGE_SPEND', `Agent ${d.agent} sent ${formatEther(amount)} ETH to ${d.recipient}.`, e.id);
      if (recent > rules.maxSpendsPerHour) incident(e.treasury, 'critical', 'SPEND_BURST', `${recent} agent spends in the last hour (rule: ${rules.maxSpendsPerHour}).`, e.id);
      if (rules.flagSpendsWithoutGuard && guardCheck && !guardCheck(e.treasury, Number(d.allowanceId), getAddress(d.recipient), String(d.amount)))
        incident(e.treasury, 'warn', 'SPEND_WITHOUT_GUARD', `Allowance ${d.allowanceId} spent ${formatEther(amount)} ETH without a matching Guard check in the last 15 minutes. Detected after it was mined.`, e.id);
      break;
    }
    case 'Frozen': incident(e.treasury, 'warn', 'FROZEN', `Treasury frozen by ${d.by} (epoch ${d.freezeEpoch}).`, e.id); break;
    case 'Unfrozen': incident(e.treasury, 'info', 'UNFROZEN', `Treasury unfrozen (epoch ${d.freezeEpoch}).`, e.id); break;
    case 'GuardianSet': incident(e.treasury, 'warn', 'GUARDIAN_CHANGED', `Guardian set to ${d.guardian}.`, e.id); break;
    case 'AllowanceSet': incident(e.treasury, 'info', d.created ? 'ALLOWANCE_CREATED' : 'ALLOWANCE_CHANGED', `Allowance ${d.allowanceId} for agent ${d.agent}: up to ${formatEther(BigInt(d.maxPerTx))} ETH per transaction.`, e.id); break;
    case 'AllowanceRevoked': incident(e.treasury, 'info', 'ALLOWANCE_REVOKED', `Allowance ${d.allowanceId} revoked.`, e.id); break;
    case 'Withdrawn': incident(e.treasury, 'info', 'WITHDRAWN', `Owner withdrew ${formatEther(BigInt(d.amount))} ETH to ${d.recipient}.`, e.id); break;
  }
}

export function startSentinel() { onEvent(handle); }
