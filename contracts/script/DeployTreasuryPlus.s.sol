// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {QyronKeyRegistry} from "../src/QyronKeyRegistry.sol";
import {IMLDSAVerifier} from "../src/vendor/fireblocks-mldsa/IMLDSAVerifier.sol";
import {QuantumTreasuryPlusFactory} from "../src/v2/QuantumTreasuryPlusFactory.sol";

/// Phase 2.7A.2: deploys ONLY the V2 QuantumTreasuryPlusFactory, wired to the existing Phase 7 verifier and registry.
/// Writes ../deployments/<chainId>.treasury.json on a real broadcast only, with activation INACTIVE.
///
/// Env:
///   QYRON_VERIFIER, QYRON_REGISTRY      existing deployments to reuse (required; pinned on 4663)
///   QYRON_TREASURY_ETH_CAP_WEI          per-treasury ETH balance cap (required; <= 0.001 ETH on 4663, also enforced
///                                       by the factory constructor). ERC-20 support is off on 4663 (maxTokenCap = 0).
///   QYRON_OPERATOR_AUTHORIZED           explicit operator authorization of this deployment (4663)
///   QYRON_TREASURY_RELEASE_APPROVED     Treasury+ public release approved by the operator (4663). Its basis must be an
///                                       independent review and recorded controlled mainnet E2E, or the separately named
///                                       exact public waiver/accepted functional lifecycle path. Never implies an audit.
///
/// Public waiver flags are default false; terms must be explicitly approved, never inferred.
/// QYRON_TREASURY_RESTRICTED_WAIVER_CONFIRMED has no effect here.
/// NOT authorized for use yet (docs/V2_TREASURY_DEPLOYMENT.md). Every broadcast needs explicit operator approval.
contract DeployTreasuryPlus is Script {
    address internal constant MAINNET_VERIFIER = 0x24D4bCd682dc47b081Cfe49281B7E6E6b5A53FD7;
    address internal constant MAINNET_REGISTRY = 0x6985bF95a702CDc20e4D0C56cafA55d6B907D557;
    bytes32 internal constant MAINNET_VERIFIER_CODEHASH = 0xef0f1e3bc1bc2007290bace64f125dc9e0501c460bfc461ff27dfd84f24b204e;
    bytes32 internal constant MAINNET_REGISTRY_CODEHASH = 0x187edbf49548ee4967484a6c2cf44642f3b2d9b1d0a761c0cb34f5d2f02eab50;
    uint256 internal constant MAINNET_MAX_ETH_CAP = 0.001 ether;

    // Proposed public exception: inert until explicitly accepted by the operator and attested by exact hash.
    bytes32 internal constant PUBLIC_WAIVER_TERMS_SHA256 = 0x819221a55591b15cabcf1888609d228b0b7c482c123ce99fbcf2fcc8d9e4b1ba;

    function run() external {
        address verifier = vm.envAddress("QYRON_VERIFIER");
        address registry = vm.envAddress("QYRON_REGISTRY");
        uint256 cap = vm.envUint("QYRON_TREASURY_ETH_CAP_WEI");
        uint256 maxTokenCap = block.chainid == 4663 ? 0 : vm.envOr("QYRON_TREASURY_MAX_TOKEN_CAP", uint256(0));
        _validate(verifier, registry, cap, maxTokenCap, vm.envOr("QYRON_OPERATOR_AUTHORIZED", false),
            vm.envOr("QYRON_TREASURY_RELEASE_APPROVED", false));

        bool waiverUsed = _validatePublicReadinessOrWaiver(
            vm.envOr("QYRON_TREASURY_INDEPENDENT_REVIEW_CONFIRMED", false),
            vm.envOr("QYRON_TREASURY_CONTROLLED_E2E_PASSED", false),
            vm.envOr("QYRON_TREASURY_PUBLIC_WAIVER_CONFIRMED", false),
            vm.envOr("QYRON_TREASURY_PUBLIC_WAIVER_SHA256", bytes32(0)),
            vm.envOr("QYRON_TREASURY_CONTROLLED_LIFECYCLE_ACCEPTED", false));

        vm.startBroadcast();
        if (waiverUsed) {
            (, address sender,) = vm.readCallers();
            _validatePublicWaiverScope(sender, vm.getNonce(sender), cap, maxTokenCap);
        }
        QuantumTreasuryPlusFactory f =
            new QuantumTreasuryPlusFactory(IMLDSAVerifier(verifier), QyronKeyRegistry(registry), cap, maxTokenCap);
        vm.stopBroadcast();

        console2.log("treasuryFactory", address(f));
        if (!vm.isContext(VmSafe.ForgeContext.ScriptBroadcast) && !vm.isContext(VmSafe.ForgeContext.ScriptResume)) {
            console2.log("dry run: deployment record NOT written");
            return;
        }
        address helper = QyronKeyRegistry(registry).HELPER();
        string memory o = "treasury";
        vm.serializeUint(o, "schemaVersion", 1);
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeString(o, "factoryKind", "treasury-plus-v2");
        vm.serializeString(o, "securityClearanceBasis", waiverUsed ? "OPERATOR_PUBLIC_WAIVER_HISTORICAL_FAILURES_PRESERVED" : "INDEPENDENT_REVIEW_AND_CONTROLLED_E2E");
        if (waiverUsed) vm.serializeBytes32(o, "operatorWaiverTermsSha256", PUBLIC_WAIVER_TERMS_SHA256);
        vm.serializeAddress(o, "factory", address(f));
        vm.serializeAddress(o, "verifier", verifier);
        vm.serializeAddress(o, "registry", registry);
        vm.serializeAddress(o, "helper", helper);
        vm.serializeUint(o, "ethCap", cap);
        vm.serializeUint(o, "maxTokenCap", maxTokenCap);
        vm.serializeBytes32(o, "factoryCodehash", address(f).codehash);
        vm.serializeBytes32(o, "verifierCodehash", verifier.codehash);
        vm.serializeBytes32(o, "registryCodehash", registry.codehash);
        vm.serializeBytes32(o, "helperCodehash", helper.codehash);
        vm.serializeString(o, "activation", vm.serializeString("activation", "status", "INACTIVE"));
        // On Arbitrum block.number is the L1 origin; the actual L2 receipt is obtained after broadcast.
        vm.serializeUint(o, "simulationEvmBlockNumber", block.number);
        vm.serializeBool(o, "receiptReconciliationRequired", true);
        string memory json = vm.serializeUint(o, "deployBlock", 0);
        vm.writeJson(json, string.concat("../deployments/", vm.toString(block.chainid), ".treasury.json"));
    }

    /// Flags attest actual decisions; they do not constitute operator approval.
    /// The functional lifecycle exception never labels historical envelope failures as passing.
    function _validatePublicReadinessOrWaiver(
        bool reviewed, bool e2ePassed, bool waived, bytes32 termsHash, bool lifecycleAccepted
    ) internal view returns (bool) {
        if (block.chainid != 4663) return false;
        if (reviewed || !waived) {
            _validatePublicReadiness(reviewed, e2ePassed);
            return false;
        }
        require(PUBLIC_WAIVER_TERMS_SHA256 != bytes32(0) && termsHash == PUBLIC_WAIVER_TERMS_SHA256,
            "public waiver terms hash");
        require(lifecycleAccepted, "accepted restricted functional lifecycle required");
        return true;
    }

    function _validatePublicWaiverScope(address sender, uint64 senderNonce, uint256 cap, uint256 tokenCap)
        internal pure
    {
        require(sender == 0xe1a3EC69035c907Bf9e06892baf8B8F85Ea9fA1F, "public waiver deployer");
        require(senderNonce == 4, "public waiver nonce");
        require(cap == MAINNET_MAX_ETH_CAP && tokenCap == 0, "public waiver immutable caps");
    }

    function _validatePublicReadiness(bool reviewed, bool e2ePassed) internal view {
        if (block.chainid == 4663) {
            require(reviewed, "independent Treasury+ review required");
            require(e2ePassed, "controlled Treasury+ mainnet E2E required");
        }
    }

    function _validate(address verifier, address registry, uint256 cap, uint256 maxTokenCap, bool authorized, bool approved)
        internal
        view
    {
        require(block.chainid == 31337 || block.chainid == 4663, "unsupported deployment chain");
        require(cap > 0, "cap required");
        if (block.chainid == 4663) {
            require(authorized, "explicit operator authorization required");
            require(approved, "Treasury+ public release approval required");
            require(cap <= MAINNET_MAX_ETH_CAP, "treasury cap above 0.001 ETH");
            require(maxTokenCap == 0, "ETH only on 4663");
            require(verifier == MAINNET_VERIFIER && verifier.codehash == MAINNET_VERIFIER_CODEHASH, "verifier pin");
            require(registry == MAINNET_REGISTRY && registry.codehash == MAINNET_REGISTRY_CODEHASH, "registry pin");
        }
    }
}
