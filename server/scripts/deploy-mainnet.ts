// Deploys the VAURY Treasury+ factory on Robinhood Chain (4663), reusing the verifier and key registry already
// on chain (pinned in the factory). Usage: npx tsx scripts/deploy-mainnet.ts [--estimate]
// The deployer key lives only in project9/.env.deployer (created on first run, never printed).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, defineChain, encodeDeployData, fallback, formatEther, http, keccak256, parseEther } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { factoryArtifact } from '../src/artifacts.ts';

const RPCS = ['https://rpc.mainnet.chain.robinhood.com', 'https://robinhood-rpc.publicnode.com'];
const VERIFIER = '0x24D4bCd682dc47b081Cfe49281B7E6E6b5A53FD7';
const REGISTRY = '0x6985bF95a702CDc20e4D0C56cafA55d6B907D557';
const HELPER = '0x5d1320aC816ca838a3326cF2F2e3ABcd3a31c8Ad';
const CAP = parseEther('0.001');
const envFile = fileURLToPath(new URL('../../.env.deployer', import.meta.url));
if (!existsSync(envFile)) writeFileSync(envFile, `DEPLOYER_KEY=${generatePrivateKey()}\n`, { mode: 0o600 });
const key = readFileSync(envFile, 'utf8').match(/DEPLOYER_KEY=(0x[0-9a-fA-F]{64})/)![1] as `0x${string}`;
const acct = privateKeyToAccount(key);
const chain = defineChain({ id: 4663, name: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: RPCS } } });
const transport = fallback(RPCS.map((u) => http(u, { retryCount: 3, retryDelay: 800 })));
const pub = createPublicClient({ chain, transport });

const f = factoryArtifact();
const data = encodeDeployData({ abi: f.abi, bytecode: f.bytecode, args: [VERIFIER, REGISTRY, CAP, 0n] });
const [bal, gasPrice, vCode, rCode] = await Promise.all([pub.getBalance({ address: acct.address }), pub.getGasPrice(), pub.getCode({ address: VERIFIER }), pub.getCode({ address: REGISTRY })]);
console.log('deployer', acct.address, 'balance', formatEther(bal), 'ETH');
console.log('verifier code hash', keccak256(vCode!), ' registry code hash', keccak256(rCode!));
const gas = await pub.estimateGas({ account: acct.address, data }).catch((e) => { console.log('estimate failed:', e.shortMessage ?? e.message); return 0n; });
const cost = gas * gasPrice;
console.log('gas', gas.toString(), 'gasPrice', formatEther(gasPrice * 1_000_000_000n), 'gwei', 'cost ≈', formatEther(cost), 'ETH');
if (process.argv.includes('--estimate') || gas === 0n) process.exit(0);
if (bal < (cost * 13n) / 10n) { console.log(`Not enough ETH. Send at least ${formatEther((cost * 15n) / 10n)} ETH to ${acct.address}.`); process.exit(1); }

const wallet = createWalletClient({ chain, transport, account: acct });
const hash = await wallet.sendTransaction({ data, gas: (gas * 12n) / 10n });
console.log('tx', hash);
const r = await pub.waitForTransactionReceipt({ hash, timeout: 180_000 });
if (r.status !== 'success' || !r.contractAddress) throw new Error('factory deploy failed');
const out = { chainId: 4663, rpc: RPCS[0], factory: r.contractAddress, verifier: VERIFIER, registry: REGISTRY, helper: HELPER, ethCap: CAP.toString(), deployBlock: Number(r.blockNumber), tx: hash, deployer: acct.address };
writeFileSync(fileURLToPath(new URL('../../deployments/4663.json', import.meta.url)), JSON.stringify(out, null, 2) + '\n');
console.log('factory', r.contractAddress, 'block', r.blockNumber, '→ deployments/4663.json');
