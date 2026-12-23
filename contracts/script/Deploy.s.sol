// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {QuantumVaultFactory} from "../src/QuantumVaultFactory.sol";
import {TestToken} from "./TestToken.sol";

/// Deploys the Keccak helper (raw runtime, code-hash pinned) and the QuantumVaultFactory, which itself
/// deploys MLDSA44Verifier and QyronKeyRegistry. Writes ../deployments/<chainId>.json.
///
/// Env:
///   QYRON_ALPHA_CREATORS   comma-separated addresses allowed to create vaults (required)
///   QYRON_ETH_CAP_WEI      per-vault ETH balance cap (required)
///   QYRON_TOKEN            supported ERC-20 or 0x0 (optional; default none)
///   QYRON_TOKEN_CAP        per-vault token cap (optional)
///   QYRON_LOCAL_TEST_TOKEN deploy the local QTEST token as the supported token (chain 31337 only)
///
/// Mainnet use is Phase 7 and requires explicit operator approval.
contract Deploy is Script {
    bytes32 internal constant F1600_CODEHASH = 0x4afb4435879cdf8e50474c7aab2bc3a679caed432550ad6dba64f509309a817b;

    function run() external {
        address[] memory creators = vm.envAddress("QYRON_ALPHA_CREATORS", ",");
        uint256 ethCap = vm.envUint("QYRON_ETH_CAP_WEI");
        address token = vm.envOr("QYRON_TOKEN", address(0));
        uint256 tokenCap = vm.envOr("QYRON_TOKEN_CAP", uint256(0));
        bool localToken = vm.envOr("QYRON_LOCAL_TEST_TOKEN", false);
        _validateConfiguration(
            creators, ethCap, token, tokenCap, localToken, vm.envOr("QYRON_OPERATOR_AUTHORIZED", false)
        );

        string memory hexStr = vm.readFile("helpers/f1600_170.hex");
        bytes memory runtime = vm.parseBytes(string.concat("0x", _trim(hexStr)));
        bytes memory init = bytes.concat(hex"61", bytes2(uint16(runtime.length)), hex"80600a5f395ff3", runtime);

        vm.startBroadcast();
        address helper;
        assembly {
            helper := create(0, add(init, 32), mload(init))
        }
        require(helper.codehash == F1600_CODEHASH, "helper code hash mismatch");
        if (localToken) {
            token = address(new TestToken());
            tokenCap = 1_000_000 ether;
        }
        QuantumVaultFactory factory = new QuantumVaultFactory(helper, creators, ethCap, token, tokenCap);
        vm.stopBroadcast();

        console2.log("helper", helper);
        console2.log("verifier", address(factory.verifier()));
        console2.log("registry", address(factory.registry()));
        // Only a real broadcast may write the deployment record the frontend trusts: a dry run must
        // never leave simulated addresses behind (Phase 7 review finding QF-19).
        if (!vm.isContext(VmSafe.ForgeContext.ScriptBroadcast) && !vm.isContext(VmSafe.ForgeContext.ScriptResume)) {
            console2.log("dry run: deployment record NOT written");
            return;
        }
        string memory o = "deployment";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeAddress(o, "helper", helper);
        vm.serializeAddress(o, "factory", address(factory));
        vm.serializeAddress(o, "verifier", address(factory.verifier()));
        vm.serializeAddress(o, "registry", address(factory.registry()));
        vm.serializeAddress(o, "token", token);
        vm.serializeUint(o, "tokenCap", tokenCap);
        vm.serializeUint(o, "ethCap", ethCap);
        // Runtime code hashes the frontend requires before enabling any transaction.
        vm.serializeBytes32(o, "helperCodehash", helper.codehash);
        vm.serializeBytes32(o, "factoryCodehash", address(factory).codehash);
        vm.serializeBytes32(o, "verifierCodehash", address(factory.verifier()).codehash);
        vm.serializeBytes32(o, "registryCodehash", address(factory.registry()).codehash);
        // Simulation block: never later than the real inclusion block, so safe as a log start.
        vm.serializeUint(o, "deployBlock", block.number);
        string memory json = vm.serializeAddress(o, "alphaCreators", creators);
        vm.writeJson(json, string.concat("../deployments/", vm.toString(block.chainid), ".json"));
        console2.log("factory", address(factory));
    }

    function _validateConfiguration(
        address[] memory creators,
        uint256 ethCap,
        address token,
        uint256 tokenCap,
        bool localToken,
        bool authorized
    ) internal view {
        require(block.chainid == 31337 || block.chainid == 4663, "unsupported deployment chain");
        if (block.chainid == 4663) {
            // A dry run is also gated: the operator must review parameters before this script
            // can ever build a broadcast bundle. This is not itself operator approval.
            require(authorized, "explicit operator authorization required");
            require(token == address(0) && tokenCap == 0 && !localToken, "first alpha is ETH only");
        }
        require(!localToken || block.chainid == 31337, "test token is local only");
        require(creators.length > 0 && ethCap > 0, "creators and cap required");
        for (uint256 i; i < creators.length; ++i) {
            require(creators[i] != address(0), "zero alpha creator");
            for (uint256 j; j < i; ++j) require(creators[i] != creators[j], "duplicate alpha creator");
        }
    }

    function _trim(string memory s) private pure returns (string memory) {
        bytes memory b = bytes(s);
        uint256 n = b.length;
        while (n > 0 && (b[n - 1] == 0x0a || b[n - 1] == 0x0d || b[n - 1] == 0x20)) n--;
        bytes memory o = new bytes(n);
        for (uint256 i; i < n; ++i) o[i] = b[i];
        return string(o);
    }
}
