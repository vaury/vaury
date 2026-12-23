// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {QyronKeyRegistry} from "../src/QyronKeyRegistry.sol";
import {IMLDSAVerifier} from "../src/vendor/fireblocks-mldsa/IMLDSAVerifier.sol";
import {QuantumTreasuryPlusRestrictedFactory} from "../src/v2/QuantumTreasuryPlusRestrictedFactory.sol";

/// @notice Deploys the restricted V2 factory with fixed 0.001 ETH / zero token caps.
/// Required: QYRON_VERIFIER, QYRON_REGISTRY, QYRON_TREASURY_TEST_OWNER.
/// Mainnet additionally needs explicit transaction approval backed by QYRON_OPERATOR_AUTHORIZED,
/// QYRON_TREASURY_CONTROLLED_TEST_APPROVED and QYRON_TREASURY_INDEPENDENT_REVIEW_CONFIRMED.
/// Flags attest actual approvals; they do not grant approval. No waiver is assumed.
/// Writes <chainId>.treasury-restricted.json INACTIVE only after broadcast. Never changes V1/public records.
contract DeployTreasuryPlusRestricted is Script {
    address internal constant MAINNET_VERIFIER = 0x24D4bCd682dc47b081Cfe49281B7E6E6b5A53FD7;
    address internal constant MAINNET_REGISTRY = 0x6985bF95a702CDc20e4D0C56cafA55d6B907D557;
    bytes32 internal constant MAINNET_VERIFIER_CODEHASH = 0xef0f1e3bc1bc2007290bace64f125dc9e0501c460bfc461ff27dfd84f24b204e;
    bytes32 internal constant MAINNET_REGISTRY_CODEHASH = 0x187edbf49548ee4967484a6c2cf44642f3b2d9b1d0a761c0cb34f5d2f02eab50;
    uint256 internal constant MAINNET_MAX_ETH_CAP = 0.001 ether;

    function run() external {
        address verifier = vm.envAddress("QYRON_VERIFIER");
        address registry = vm.envAddress("QYRON_REGISTRY");
        uint256 cap = 0.001 ether;
        address testOwner = vm.envAddress("QYRON_TREASURY_TEST_OWNER");
        _validateTestOwner(testOwner);
        uint256 maxTokenCap = 0;
        _validate(verifier, registry, cap, maxTokenCap, vm.envOr("QYRON_OPERATOR_AUTHORIZED", false),
            vm.envOr("QYRON_TREASURY_CONTROLLED_TEST_APPROVED", false));

        bool waiverUsed = _validateReviewOrWaiver(
            vm.envOr("QYRON_TREASURY_INDEPENDENT_REVIEW_CONFIRMED", false),
            vm.envOr("QYRON_TREASURY_RESTRICTED_WAIVER_CONFIRMED", false),
            vm.envOr("QYRON_TREASURY_RESTRICTED_WAIVER_SHA256", bytes32(0)), testOwner);


        vm.startBroadcast();
        if (waiverUsed) {
            (, address sender,) = vm.readCallers();
            _validateWaiverSender(sender, vm.getNonce(sender));
        }
        QuantumTreasuryPlusRestrictedFactory f =
            new QuantumTreasuryPlusRestrictedFactory(IMLDSAVerifier(verifier), QyronKeyRegistry(registry), testOwner);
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
        vm.serializeString(o, "factoryKind", "treasury-plus-v2-restricted");
        vm.serializeAddress(o, "factory", address(f));
        vm.serializeAddress(o, "testOwner", testOwner);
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
        vm.writeJson(json, string.concat("../deployments/", vm.toString(block.chainid), ".treasury-restricted.json"));
    }

    function _validateTestOwner(address testOwner) internal pure {
        require(testOwner != address(0), "nonzero test owner required");
    }

    // Terms hash is an approved-record binding, not proof that a review occurred.
    function _validateReviewOrWaiver(bool reviewed, bool waived, bytes32 termsHash, address testOwner)
        internal view returns (bool waiverUsed)
    {
        if (block.chainid != 4663 || reviewed || !waived) { _validateReview(reviewed); return false; }
        require(termsHash == 0x7aec9dda9fa951857652e02b2fb62b2daa88c8a8131fac92b70c731a83abf37c, "restricted waiver terms hash");
        require(testOwner == 0x696D67f237B3E9f42bdE067DEb34273B421ED6E0, "restricted waiver owner");
        return true;
    }

    function _validateWaiverSender(address sender, uint64 senderNonce) internal pure {
        require(sender == 0xe1a3EC69035c907Bf9e06892baf8B8F85Ea9fA1F, "restricted waiver deployer");
        require(senderNonce == 1, "restricted waiver nonce");
    }

    function _validateReview(bool reviewed) internal view {
        if (block.chainid == 4663) {
            require(reviewed, "independent Treasury+ review required");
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
            require(approved, "Treasury+ controlled test approval required");
            require(cap <= MAINNET_MAX_ETH_CAP, "treasury cap above 0.001 ETH");
            require(maxTokenCap == 0, "ETH only on 4663");
            require(verifier == MAINNET_VERIFIER && verifier.codehash == MAINNET_VERIFIER_CODEHASH, "verifier pin");
            require(registry == MAINNET_REGISTRY && registry.codehash == MAINNET_REGISTRY_CODEHASH, "registry pin");
        }
    }
}
