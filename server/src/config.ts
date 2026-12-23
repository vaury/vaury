import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Address } from 'viem';

const CHAIN_ID = Number(process.env.CHAIN_ID ?? 31337);
const dep = JSON.parse(readFileSync(fileURLToPath(new URL(`../../deployments/${CHAIN_ID}.json`, import.meta.url)), 'utf8'));

export const config = {
  chainId: CHAIN_ID,
  rpc: process.env.RPC_URL ?? dep.rpc ?? 'http://127.0.0.1:8546',
  factory: dep.factory as Address,
  helper: dep.helper as Address,
  verifier: dep.verifier as Address,
  registry: dep.registry as Address,
  deployBlock: BigInt(dep.deployBlock ?? 0),
  ethCap: BigInt(dep.ethCap ?? 0),
  port: Number(process.env.PORT ?? 8590),
  host: process.env.HOST ?? '127.0.0.1',
  dataDir: process.env.DATA_DIR ?? fileURLToPath(new URL('../data/', import.meta.url)),
  allowedOrigins: (process.env.ALLOWED_ORIGINS ?? 'http://localhost:3009,http://127.0.0.1:3009').split(',').map((s) => s.trim()).filter(Boolean),
  publicUrl: process.env.PUBLIC_URL ?? 'http://localhost:3009',
  radarIntervalMs: Number(process.env.RADAR_INTERVAL_MS ?? 5000),
  radarMaxRange: BigInt(process.env.RADAR_MAX_RANGE ?? 5000),
  telegramToken: process.env.TELEGRAM_BOT_TOKEN ?? '',
  appName: process.env.APP_NAME ?? 'VAURY',
};
