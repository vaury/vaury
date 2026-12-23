import { defineChain } from 'viem';

export const API = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://127.0.0.1:8590';
export const CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID ?? 31337);
export const RPC = (import.meta.env.VITE_RPC_URL as string | undefined) ?? 'http://127.0.0.1:8546';
export const RPCS = [RPC, ...((import.meta.env.VITE_RPC_FALLBACKS as string | undefined) ?? '').split(',').map((s) => s.trim()).filter(Boolean)];
export const APP_NAME = (import.meta.env.VITE_APP_NAME as string | undefined) ?? 'VAURY';
export const EXPLORER = CHAIN_ID === 4663 ? 'https://robinhoodchain.blockscout.com' : '';

export const chain = defineChain({
  id: CHAIN_ID,
  name: CHAIN_ID === 4663 ? 'Robinhood Chain' : 'Local test chain',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
  blockExplorers: EXPLORER ? { default: { name: 'Blockscout', url: EXPLORER } } : undefined,
});

export const txUrl = (h: string) => (EXPLORER ? `${EXPLORER}/tx/${h}` : '');
export const addrUrl = (a: string) => (EXPLORER ? `${EXPLORER}/address/${a}` : '');

export const X_URL = (import.meta.env.VITE_X_URL as string | undefined) ?? '';
export const GITHUB_URL = (import.meta.env.VITE_GITHUB_URL as string | undefined) ?? '';
export const TOKEN_CA = (import.meta.env.VITE_TOKEN_CA as string | undefined) ?? '';
export const ETH_CAP_LABEL = CHAIN_ID === 4663 ? '0.001 ETH' : '1 ETH (local)';
