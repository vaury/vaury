// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {MLDSA44Verifier} from "../src/vendor/fireblocks-mldsa/MLDSA44Verifier.sol";
import {QyronKeyRegistry} from "../src/QyronKeyRegistry.sol";
import {IMLDSAVerifier} from "../src/vendor/fireblocks-mldsa/IMLDSAVerifier.sol";
import {QuantumTreasuryPlusFactory} from "../src/v2/QuantumTreasuryPlusFactory.sol";

/// Deploys VAURY on Ink (57073) from a fresh deployer: F1600 helper, MLDSA44Verifier, QyronKeyRegistry, then the
/// Treasury+ factory, which pins the verifier and registry by address and code hash (constants in the factory).
/// Env: VAURY_ETH_CAP_WEI (<= 0.001 ETH).
contract DeployInk is Script {
    bytes32 internal constant F1600_CODEHASH = 0x4afb4435879cdf8e50474c7aab2bc3a679caed432550ad6dba64f509309a817b;

    function run() external {
        require(block.chainid == 57073 || block.chainid == 31337, "Ink only");
        uint256 ethCap = vm.envUint("VAURY_ETH_CAP_WEI");
        string memory hexStr = vm.readFile("helpers/f1600_170.hex");
        bytes memory runtime = vm.parseBytes(string.concat("0x", _trim(hexStr)));
        bytes memory init = bytes.concat(hex"61", bytes2(uint16(runtime.length)), hex"80600a5f395ff3", runtime);

        vm.startBroadcast();
        address helper;
        assembly {
            helper := create(0, add(init, 32), mload(init))
        }
        require(helper.codehash == F1600_CODEHASH, "helper code hash mismatch");
        MLDSA44Verifier verifier = new MLDSA44Verifier(helper);
        QyronKeyRegistry registry = new QyronKeyRegistry(helper);
        console2.log("verifier", address(verifier));
        console2.logBytes32(address(verifier).codehash);
        console2.log("registry", address(registry));
        console2.logBytes32(address(registry).codehash);
        QuantumTreasuryPlusFactory factory =
            new QuantumTreasuryPlusFactory(IMLDSAVerifier(address(verifier)), registry, ethCap, 0);
        vm.stopBroadcast();

        console2.log("helper", helper);
        console2.log("factory", address(factory));
        if (!vm.isContext(VmSafe.ForgeContext.ScriptBroadcast) && !vm.isContext(VmSafe.ForgeContext.ScriptResume)) {
            console2.log("dry run: deployment record NOT written");
            return;
        }
        string memory o = "deployment";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeString(o, "rpc", "https://rpc-gel.inkonchain.com");
        vm.serializeAddress(o, "helper", helper);
        vm.serializeAddress(o, "verifier", address(verifier));
        vm.serializeAddress(o, "registry", address(registry));
        vm.serializeUint(o, "ethCap", ethCap);
        vm.serializeUint(o, "deployBlock", block.number);
        vm.serializeAddress(o, "deployer", msg.sender);
        string memory json = vm.serializeAddress(o, "factory", address(factory));
        vm.writeJson(json, string.concat("../deployments/", vm.toString(block.chainid), ".json"));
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
