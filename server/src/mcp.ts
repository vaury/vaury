// MCP agent interface (Streamable HTTP, JSON responses). Tools are scoped by the API key: read, guard, prepare, paper.
// Nothing here signs or sends a transaction. prepare_agent_spend returns an unsigned call that the agent signs itself.
import { encodeFunctionData, getAddress, isAddress, parseEther, formatEther } from 'viem';
import { config } from './config.ts';
import { audit } from './db.ts';
import { readTreasury, TREASURY_ABI } from './chain.ts';
import { evaluate } from './guard.ts';
import { eventsFor } from './radar.ts';
import { incidents, lockOf } from './sentinel.ts';
import { history, order, portfolio, price, SYMBOLS, type Sym } from './paper.ts';
import type { ApiKey, Scope } from './keys.ts';

const PROTOCOL = '2025-06-18';
type Tool = { name: string; scope: Scope; description: string; inputSchema: Record<string, unknown>; run: (k: ApiKey, a: any) => Promise<unknown> };
const obj = (props: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties: props, required, additionalProperties: false });
const amountProps = { amountEth: { type: 'string', description: 'Amount in ETH, e.g. "0.0002"' } };
const wei = (a: any) => {
  if (typeof a.amountEth !== 'string' || !/^[0-9]*\.?[0-9]+$/.test(a.amountEth)) throw new Error('amountEth must be a decimal string');
  return parseEther(a.amountEth);
};
const allowanceOf = (k: ApiKey, a: any) => {
  const id = k.allowanceId ?? (a.allowanceId !== undefined ? Number(a.allowanceId) : NaN);
  if (!Number.isInteger(id) || id < 0) throw new Error('allowanceId is required for this key');
  if (k.allowanceId !== null && id !== k.allowanceId) throw new Error('This key is limited to allowance ' + k.allowanceId);
  return id;
};
const recipientOf = (a: any) => { if (!isAddress(a.recipient)) throw new Error('recipient must be an address'); return getAddress(a.recipient); };

const TOOLS: Tool[] = [
  {
    name: 'treasury_status', scope: 'read', description: 'Balance, frozen state, guardian and every allowance of the treasury this key belongs to.',
    inputSchema: obj({}), run: async (k) => {
      const t = await readTreasury(k.treasury);
      return { ...t, balanceEth: formatEther(BigInt(t.balance)), emergencyStop: lockOf(k.treasury) ?? null };
    },
  },
  {
    name: 'allowance_status', scope: 'read', description: 'Limits, spent amounts, allow-listed recipients and what can be spent right now for one allowance.',
    inputSchema: obj({ allowanceId: { type: 'integer' } }), run: async (k, a) => {
      const t = await readTreasury(k.treasury);
      const al = t.allowances[allowanceOf(k, a)];
      if (!al) throw new Error('Unknown allowance');
      return { ...al, spendableEth: formatEther(BigInt(al.spendable)) };
    },
  },
  {
    name: 'guard_check', scope: 'guard', description: 'Advisory check of a planned agent spend: simulates the exact call and applies the owner policy. Returns allow, warn or deny with reasons.',
    inputSchema: obj({ allowanceId: { type: 'integer' }, recipient: { type: 'string' }, ...amountProps }, ['recipient', 'amountEth']),
    run: async (k, a) => evaluate({ treasury: k.treasury, allowanceId: allowanceOf(k, a), recipient: recipientOf(a), amountWei: wei(a).toString() }, `mcp:${k.id}`),
  },
  {
    name: 'prepare_agent_spend', scope: 'prepare',
    description: 'Runs guard_check and, unless it says deny, returns the unsigned agentSpend call (to, data, value, chainId). Your agent wallet signs and sends it. The server never signs.',
    inputSchema: obj({ allowanceId: { type: 'integer' }, recipient: { type: 'string' }, ...amountProps }, ['recipient', 'amountEth']),
    run: async (k, a) => {
      const id = allowanceOf(k, a), recipient = recipientOf(a), amount = wei(a);
      const g = await evaluate({ treasury: k.treasury, allowanceId: id, recipient, amountWei: amount.toString() }, `mcp:${k.id}`);
      if (g.verdict === 'deny') return { prepared: false, guard: g };
      const data = encodeFunctionData({ abi: TREASURY_ABI, functionName: 'agentSpend', args: [BigInt(id), recipient, amount] });
      audit(`key:${k.id}`, k.treasury, 'mcp.prepare', { id, recipient, amount: amount.toString() });
      return { prepared: true, guard: g, unsignedTx: { chainId: config.chainId, to: getAddress(k.treasury), data, value: '0' } };
    },
  },
  {
    name: 'recent_activity', scope: 'read', description: 'Latest on-chain events of the treasury (deposits, spends, freezes, allowance changes).',
    inputSchema: obj({ limit: { type: 'integer', minimum: 1, maximum: 100 } }), run: async (k, a) => eventsFor(k.treasury, Math.min(100, Number(a.limit ?? 20))),
  },
  {
    name: 'sentinel_incidents', scope: 'read', description: 'Sentinel incidents for the treasury, newest first.',
    inputSchema: obj({}), run: async (k) => ({ emergencyStop: lockOf(k.treasury) ?? null, incidents: incidents(k.treasury, 50) }),
  },
  {
    name: 'paper_quote', scope: 'paper', description: `Live USD spot price for ${SYMBOLS.join(', ')}. Read-only.`,
    inputSchema: obj({ symbol: { type: 'string', enum: [...SYMBOLS] } }, ['symbol']), run: async (_k, a) => ({ symbol: a.symbol, usd: await price(a.symbol as Sym) }),
  },
  {
    name: 'paper_portfolio', scope: 'paper', description: 'Simulated cash, positions and P&L of this key. Starts at 10,000 paper USD.',
    inputSchema: obj({}), run: async (k) => portfolio(`key:${k.id}`),
  },
  {
    name: 'paper_order', scope: 'paper', description: 'Simulated market order. No order reaches any exchange. 0.1% simulated fee.',
    inputSchema: obj({ symbol: { type: 'string', enum: [...SYMBOLS] }, side: { type: 'string', enum: ['buy', 'sell'] }, usd: { type: 'number' }, note: { type: 'string' } }, ['symbol', 'side', 'usd']),
    run: async (k, a) => order(`key:${k.id}`, a.symbol, a.side, Number(a.usd), String(a.note ?? '')),
  },
  {
    name: 'paper_history', scope: 'paper', description: 'Simulated orders of this key, newest first.',
    inputSchema: obj({}), run: async (k) => history(`key:${k.id}`),
  },
];

export const toolList = () => TOOLS.map(({ name, scope, description }) => ({ name, scope, description }));

export async function handleMcp(key: ApiKey, body: any) {
  const one = async (m: any) => {
    const reply = (result: unknown) => ({ jsonrpc: '2.0', id: m.id, result });
    const error = (code: number, message: string) => ({ jsonrpc: '2.0', id: m.id ?? null, error: { code, message } });
    if (!m || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return error(-32600, 'Invalid request');
    if (m.id === undefined) return null; // notification
    switch (m.method) {
      case 'initialize':
        return reply({ protocolVersion: PROTOCOL, capabilities: { tools: { listChanged: false } }, serverInfo: { name: `${config.appName.toLowerCase().replace(/\s+/g, '-')}-gateway`, version: '0.1.0' },
          instructions: 'Tools are scoped to one treasury. The server never signs or sends transactions. Guard is advisory; only the on-chain allowance binds the agent.' });
      case 'ping': return reply({});
      case 'tools/list':
        return reply({ tools: TOOLS.filter((t) => key.scopes.includes(t.scope)).map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
      case 'tools/call': {
        const t = TOOLS.find((x) => x.name === m.params?.name);
        if (!t) return error(-32602, 'Unknown tool');
        if (!key.scopes.includes(t.scope)) return reply({ isError: true, content: [{ type: 'text', text: `This key does not have the "${t.scope}" scope.` }] });
        if (t.scope !== 'read' && t.scope !== 'paper' && lockOf(key.treasury))
          return reply({ isError: true, content: [{ type: 'text', text: 'Emergency stop is on for this treasury. Only the owner can clear it.' }] });
        try {
          const out = await t.run(key, m.params?.arguments ?? {});
          audit(`key:${key.id}`, key.treasury, `mcp.${t.name}`, {});
          return reply({ content: [{ type: 'text', text: JSON.stringify(out, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2) }] });
        } catch (e) {
          return reply({ isError: true, content: [{ type: 'text', text: (e as Error).message }] });
        }
      }
      default: return error(-32601, 'Method not found');
    }
  };
  if (Array.isArray(body)) { const out = (await Promise.all(body.map(one))).filter(Boolean); return out.length ? out : null; }
  return one(body);
}
