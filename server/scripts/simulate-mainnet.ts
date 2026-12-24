// Simulates (eth_call, no transaction, no ETH spent) createTreasury on the mainnet factory with a fresh
// ML-DSA-44 key: proves the factory, the shared key registry and the on-chain verifier accept a real proof,
// and reject a wrong one.
import { createPublicClient, defineChain, fallback, http, toHex, BaseError, ContractFunctionRevertedError } from 'viem';
import { readFileSync } from 'node:fs';
import { generateKeyPair } from '../../crypto/src/index.ts';
import { factoryArtifact } from '../src/artifacts.ts';
import { registrationPop } from '../src/ops.ts';
const d = JSON.parse(readFileSync(new URL('../../deployments/4663.json', import.meta.url), 'utf8'));
const chain = defineChain({ id: 4663, name: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [d.rpc] } } });
const pub = createPublicClient({ chain, transport: fallback([http(d.rpc, { timeout: 30_000 }), http('https://robinhood-rpc.publicnode.com', { timeout: 30_000 })]) });
const FA = factoryArtifact().abi;
const owner = d.deployer as `0x${string}`;
const kp = generateKeyPair();
const index = BigInt(((await pub.readContract({ address: d.factory, abi: FA, functionName: 'treasuriesOf', args: [owner] })) as string[]).length);
const pop = registrationPop(kp.seed, kp.publicKey, 4663n, d.factory, owner, index);
const sim = await pub.simulateContract({ account: owner, address: d.factory, abi: FA, functionName: 'createTreasury', args: [toHex(kp.publicKey), pop] });
console.log('ok  createTreasury would succeed, new treasury at', sim.result);
const gas = await pub.estimateContractGas({ account: owner, address: d.factory, abi: FA, functionName: 'createTreasury', args: [toHex(kp.publicKey), pop] });
const gp = await pub.getGasPrice();
console.log('    gas', gas.toString(), '≈', (Number(gas * gp) / 1e18).toFixed(7), 'ETH for a user to create a treasury');
const bad = registrationPop(generateKeyPair().seed, kp.publicKey, 4663n, d.factory, owner, index);
try { await pub.simulateContract({ account: owner, address: d.factory, abi: FA, functionName: 'createTreasury', args: [toHex(kp.publicKey), bad] }); console.log('FAIL wrong key was accepted'); process.exit(1); }
catch (e) { const r = e instanceof BaseError ? (e.walk((x) => x instanceof ContractFunctionRevertedError) as any) : null; console.log('ok  proof from a wrong key refused:', r?.data?.errorName ?? 'reverted'); }
