// Deploys the Keccak helper, ML-DSA-44 verifier, key registry and Treasury+ factory to a local anvil (chain 31337).
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, http, parseEther, concat, toHex, size, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { foundry } from 'viem/chains';
import { factoryArtifact, helperRuntime, registryArtifact, verifierArtifact } from '../src/artifacts.ts';

const RPC = process.env.RPC_URL ?? 'http://127.0.0.1:8546';
// anvil's first well-known dev key (local chain only)
const DEPLOYER = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const ETH_CAP = parseEther(process.env.ETH_CAP ?? '1');

const pub = createPublicClient({ chain: foundry, transport: http(RPC) });
const wallet = createWalletClient({ chain: foundry, transport: http(RPC), account: DEPLOYER });

async function deploy(label: string, data: Hex) {
  const hash = await wallet.sendTransaction({ data, gas: 250_000_000n });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success' || !r.contractAddress) throw new Error(`${label} deploy failed`);
  console.log(`${label.padEnd(10)} ${r.contractAddress}  gas ${r.gasUsed}`);
  return r.contractAddress;
}

const runtime = helperRuntime();
const len = size(runtime);
// PUSH2 len DUP1 PUSH1 0x0a PUSH0 CODECOPY PUSH0 RETURN, then the runtime verbatim
const helperInit = concat(['0x61', toHex(len, { size: 2 }), '0x80600a5f395ff3', runtime]);
const helper = await deploy('helper', helperInit);

const v = verifierArtifact();
const { encodeDeployData } = await import('viem');
const verifier = await deploy('verifier', encodeDeployData({ abi: v.abi, bytecode: v.bytecode, args: [helper] }));
const r = registryArtifact();
const registry = await deploy('registry', encodeDeployData({ abi: r.abi, bytecode: r.bytecode, args: [helper] }));
const f = factoryArtifact();
const factory = await deploy('factory', encodeDeployData({ abi: f.abi, bytecode: f.bytecode, args: [verifier, registry, ETH_CAP, 0n] }));

const block = await pub.getBlockNumber();
const out = { chainId: 31337, rpc: RPC, helper, verifier, registry, factory, ethCap: ETH_CAP.toString(), deployBlock: Number(block) };
const dir = fileURLToPath(new URL('../../deployments/', import.meta.url));
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}31337.json`, JSON.stringify(out, null, 2) + '\n');
console.log('wrote deployments/31337.json');
