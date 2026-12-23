// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {console2} from "forge-std/Test.sol";
import {VerifierBase} from "./VerifierBase.sol";

/// Isolated measurements (execution gas inside the EVM, excluding the 21k intrinsic + calldata cost
/// of a real transaction; see scripts/bench-onchain.sh for full transaction gas).
contract GasTest is VerifierBase {
    function test_gas_report() public {
        string memory interop = vm.readFile("test/fixtures/interop.json");
        bytes memory blob = vm.parseJsonBytes(interop, ".blobA");
        bytes memory m = vm.parseJsonBytes(interop, ".pqMessage");
        bytes memory sig = vm.parseJsonBytes(interop, ".signature");
        uint256 g = gasleft();
        address b = deployRaw(blob);
        uint256 blobGas = g - gasleft();

        g = gasleft();
        bool ok = verifier.verify(b, m, sig);
        uint256 verifyGas = g - gasleft();
        assertTrue(ok);

        console2.log("helper runtime bytes     ", helper.code.length);
        console2.log("helper deploy gas        ", helperDeployGas);
        console2.log("verifier runtime bytes   ", address(verifier).code.length);
        console2.log("verifier initcode bytes  ", type(MLDSA44VerifierInit).creationCode.length);
        console2.log("verifier deploy gas      ", verifierDeployGas);
        console2.log("key blob bytes           ", b.code.length);
        console2.log("key blob deploy gas      ", blobGas);
        console2.log("verify() gas (cold)      ", verifyGas);
        console2.log("pq message bytes         ", m.length);
        console2.log("signature bytes          ", sig.length);
        assertLt(address(verifier).code.length, 24577);
        assertLt(helper.code.length, 24577);
        assertLt(b.code.length, 24577);
    }
}

import {MLDSA44Verifier as MLDSA44VerifierInit} from "../src/vendor/fireblocks-mldsa/MLDSA44Verifier.sol";
