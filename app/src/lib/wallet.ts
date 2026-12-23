// Browser wallet connection (EIP-6963 discovery with window.ethereum fallback).
import { createPublicClient, createWalletClient, custom, fallback, getAddress, http, numberToHex, type Address, type EIP1193Provider, type WalletClient } from 'viem';
import { chain, CHAIN_ID, RPC, RPCS } from './config.ts';

export const publicClient = createPublicClient({ chain, transport: fallback(RPCS.map((u) => http(u, { retryCount: 2, retryDelay: 400 }))) });

export type Discovered = { name: string; icon?: string; rdns: string; provider: EIP1193Provider };
const found = new Map<string, Discovered>();
if (typeof window !== 'undefined') {
  window.addEventListener('eip6963:announceProvider', (e: any) => {
    const d = e.detail;
    found.set(d.info.rdns, { name: d.info.name, icon: d.info.icon, rdns: d.info.rdns, provider: d.provider });
  });
  window.dispatchEvent(new Event('eip6963:requestProvider'));
}
export function wallets(): Discovered[] {
  const list = [...found.values()];
  const inj = (window as any).ethereum as EIP1193Provider | undefined;
  if (!list.length && inj) list.push({ name: 'Browser wallet', rdns: 'injected', provider: inj });
  return list;
}

let provider: EIP1193Provider | null = null;
let client: WalletClient | null = null;
let account: Address | null = null;
const subs = new Set<() => void>();
export const onWallet = (fn: () => void) => { subs.add(fn); return () => subs.delete(fn); };
const emit = () => subs.forEach((f) => f());
export const currentAccount = () => account;
export const walletClient = () => { if (!client || !account) throw new Error('Connect a wallet first.'); return client; };

export async function connect(d: Discovered) {
  provider = d.provider;
  const accs = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
  if (!accs?.length) throw new Error('The wallet did not share an address.');
  account = getAddress(accs[0]!);
  await ensureChain();
  client = createWalletClient({ chain, transport: custom(provider), account });
  (provider as any).on?.('accountsChanged', (a: string[]) => { account = a[0] ? getAddress(a[0]) : null; client = account ? createWalletClient({ chain, transport: custom(provider!), account }) : null; emit(); });
  (provider as any).on?.('chainChanged', () => emit());
  localStorage.setItem('p9.wallet', d.rdns);
  emit();
  return account;
}

export async function ensureChain() {
  if (!provider) return;
  const id = Number(await provider.request({ method: 'eth_chainId' }));
  if (id === CHAIN_ID) return;
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: numberToHex(CHAIN_ID) }] });
  } catch (e: any) {
    if (e?.code !== 4902 && !/unrecognized|not added|unknown chain/i.test(String(e?.message))) throw new Error('Switch your wallet to ' + chain.name + ' and try again.');
    await provider.request({ method: 'wallet_addEthereumChain', params: [{ chainId: numberToHex(CHAIN_ID), chainName: chain.name, nativeCurrency: chain.nativeCurrency, rpcUrls: [RPC], blockExplorerUrls: chain.blockExplorers ? [chain.blockExplorers.default.url] : undefined }] });
  }
}

export function disconnect() { account = null; client = null; provider = null; localStorage.removeItem('p9.wallet'); emit(); }

export async function tryReconnect() {
  const rdns = localStorage.getItem('p9.wallet');
  if (!rdns) return;
  await new Promise((r) => setTimeout(r, 150));
  const d = wallets().find((w) => w.rdns === rdns);
  if (!d) return;
  const accs = (await d.provider.request({ method: 'eth_accounts' })) as string[];
  if (accs?.length) await connect(d).catch(() => {});
}
