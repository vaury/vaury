// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {QuantumVaultPublicFactory} from "../src/QuantumVaultPublicFactory.sol";
import {QyronKeyRegistry} from "../src/QyronKeyRegistry.sol";
import {IMLDSAVerifier} from "../src/vendor/fireblocks-mldsa/IMLDSAVerifier.sol";

/// Deploys ONLY the Phase 9 QuantumVaultPublicFactory, wired to the existing verifier and registry.
/// Writes ../deployments/<chainId>.public.json on a real broadcast only.
///
/// Env:
///   QYRON_VERIFIER, QYRON_REGISTRY   existing deployments to reuse (required)
///   QYRON_PUBLIC_ETH_CAP_WEI         per-vault ETH balance cap (required; <= 0.001 ETH on mainnet)
///   QYRON_OPERATOR_AUTHORIZED        explicit operator authorization (mainnet)
///   QYRON_PUBLIC_RELEASE_APPROVED    public release approved by the operator (mainnet): basis is an independent review
///                                    OR a recorded operator waiver (docs/PHASE_9_OPERATOR_WAIVER.md). Never implies an audit.
///
/// NOT authorized for use yet: public deployment needs an independent security review (docs/AUDIT_PACKAGE.md).
contract DeployPublic is Script {
    // Exact-match-verified Phase 7 deployments on chain 4663 (deployments/4663.json).
    address internal constant MAINNET_VERIFIER = 0x24D4bCd682dc47b081Cfe49281B7E6E6b5A53FD7;
    address internal constant MAINNET_REGISTRY = 0x6985bF95a702CDc20e4D0C56cafA55d6B907D557;
    bytes32 internal constant MAINNET_VERIFIER_CODEHASH = 0xef0f1e3bc1bc2007290bace64f125dc9e0501c460bfc461ff27dfd84f24b204e;
    bytes32 internal constant MAINNET_REGISTRY_CODEHASH = 0x187edbf49548ee4967484a6c2cf44642f3b2d9b1d0a761c0cb34f5d2f02eab50;
    uint256 internal constant MAINNET_MAX_INITIAL_CAP = 0.001 ether;

    function run() external {
        address verifier = vm.envAddress("QYRON_VERIFIER");
        address registry = vm.envAddress("QYRON_REGISTRY");
        uint256 cap = vm.envUint("QYRON_PUBLIC_ETH_CAP_WEI");
        _validate(
            verifier,
            registry,
            cap,
            vm.envOr("QYRON_OPERATOR_AUTHORIZED", false),
            vm.envOr("QYRON_PUBLIC_RELEASE_APPROVED", false)
        );

        vm.startBroadcast();
        QuantumVaultPublicFactory pf =
            new QuantumVaultPublicFactory(IMLDSAVerifier(verifier), QyronKeyRegistry(registry), cap);
        vm.stopBroadcast();

        console2.log("publicFactory", address(pf));
        if (!vm.isContext(VmSafe.ForgeContext.ScriptBroadcast) && !vm.isContext(VmSafe.ForgeContext.ScriptResume)) {
            console2.log("dry run: deployment record NOT written");
            return;
        }
        // Same schema as deployments/4663.json so the frontend switches factories by manifest only
        // (apps/web/src/lib/factory.ts). Activation stays INACTIVE until the operator explicitly activates it.
        address helper = QyronKeyRegistry(registry).HELPER();
        string memory o = "public";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeString(o, "factoryKind", "public");
        vm.serializeAddress(o, "factory", address(pf));
        vm.serializeAddress(o, "verifier", verifier);
        vm.serializeAddress(o, "registry", registry);
        vm.serializeAddress(o, "helper", helper);
        vm.serializeAddress(o, "token", address(0));
        vm.serializeUint(o, "tokenCap", 0);
        vm.serializeUint(o, "ethCap", cap);
        vm.serializeBytes32(o, "factoryCodehash", address(pf).codehash);
        vm.serializeBytes32(o, "verifierCodehash", verifier.codehash);
        vm.serializeBytes32(o, "registryCodehash", registry.codehash);
        vm.serializeBytes32(o, "helperCodehash", helper.codehash);
        vm.serializeString(o, "activation", vm.serializeString("activation", "status", "INACTIVE"));
        string memory json = vm.serializeUint(o, "deployBlock", block.number);
        vm.writeJson(json, string.concat("../deployments/", vm.toString(block.chainid), ".public.json"));
    }

    function _validate(address verifier, address registry, uint256 cap, bool authorized, bool publicApproved)
        internal
        view
    {
        require(block.chainid == 31337 || block.chainid == 4663, "unsupported deployment chain");
        require(cap > 0, "cap required");
        if (block.chainid == 4663) {
            require(authorized, "explicit operator authorization required");
            require(publicApproved, "independent review and public release approval required");
            require(cap <= MAINNET_MAX_INITIAL_CAP, "initial public cap above 0.001 ETH");
            require(verifier == MAINNET_VERIFIER && verifier.codehash == MAINNET_VERIFIER_CODEHASH, "verifier pin");
            require(registry == MAINNET_REGISTRY && registry.codehash == MAINNET_REGISTRY_CODEHASH, "registry pin");
        }
    }
}
