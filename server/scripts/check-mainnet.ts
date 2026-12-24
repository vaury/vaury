// Reads the deployed VAURY factory's settings on Robinhood Chain mainnet.
import { createPublicClient, defineChain, fallback, http, formatEther } from 'viem';
import { readFileSync } from 'node:fs';
import { factoryArtifact } from '../src/artifacts.ts';
const d = JSON.parse(readFileSync(new URL('../../deployments/4663.json', import.meta.url), 'utf8'));
const chain = defineChain({ id: 4663, name: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [d.rpc] } } });
const pub = createPublicClient({ chain, transport: fallback([http(d.rpc, { timeout: 15_000 }), http('https://robinhood-rpc.publicnode.com', { timeout: 15_000 })]) });
const r = (fn: string) => pub.readContract({ address: d.factory, abi: factoryArtifact().abi, functionName: fn }) as Promise<any>;
console.log('verifier', await r('verifier'));
console.log('registry', await r('registry'));
console.log('ethCap', formatEther(await r('ethCap')), 'ETH, maxTokenCap', String(await r('maxTokenCap')));
console.log('deployer balance left', formatEther(await pub.getBalance({ address: d.deployer })), 'ETH');
