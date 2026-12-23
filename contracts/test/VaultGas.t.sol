// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {console2} from "forge-std/Test.sol";
import {VaultBase} from "./VaultBase.sol";
import {QuantumVault} from "../src/QuantumVault.sol";
import {QuantumVaultFactory} from "../src/QuantumVaultFactory.sol";
import {QyronWithdrawalAuth as Auth} from "../src/QyronWithdrawalAuth.sol";

/// Execution gas (gasleft deltas; excludes 21k intrinsic + calldata). Full-tx figures: bench-onchain.
contract VaultGasTest is VaultBase {
    function test_gas_vault_operations() public {
        address[] memory creators = new address[](1);
        creators[0] = alice;
        uint256 g = gasleft();
        new QuantumVaultFactory(helper, creators, ETH_CAP, TOKEN, TOKEN_CAP);
        console2.log("factory deploy (incl. verifier + registry)", g - gasleft());

        bytes memory pkC = vm.parseJsonBytes(fx, ".pkC");
        bytes memory popC = vm.parseJsonBytes(fx, ".popAlice2KeyC");
        vm.prank(alice);
        g = gasleft();
        factory.createVault(pkC, popC);
        console2.log("createVault, new key (derive+deploy blob, PoP, vault)", g - gasleft());

        vm.prank(alice);
        g = gasleft();
        v0.depositETH{value: 5 ether}();
        console2.log("depositETH", g - gasleft());

        vm.prank(alice);
        g = gasleft();
        v0.depositToken(500 ether);
        console2.log("depositToken", g - gasleft());

        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Eth1");
        bytes memory e = _ecdsa(ALICE_KEY, v0, w);
        g = gasleft();
        v0.withdraw(w, e, pq);
        console2.log("withdraw ETH (cold)", g - gasleft());

        // token withdrawal with nonce 1 is not pre-signed; measure on v0 fresh state via snapshot
        console2.log("vault runtime bytes", address(v0).code.length);
        console2.log("factory runtime bytes", address(factory).code.length);
        console2.log("registry runtime bytes", address(factory.registry()).code.length);
    }

    function test_gas_withdraw_token() public {
        vm.prank(alice);
        v0.depositToken(500 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Token");
        bytes memory e = _ecdsa(ALICE_KEY, v0, w);
        uint256 g = gasleft();
        v0.withdraw(w, e, pq);
        console2.log("withdraw token (cold)", g - gasleft());
    }

    function test_gas_create_vault_existing_key() public {
        bytes memory pop = vm.parseJsonBytes(fx, ".popAlice2KeyA");
        vm.prank(alice);
        uint256 g = gasleft();
        factory.createVault(pkA, pop);
        console2.log("createVault, existing key (blob reused, PoP, vault)", g - gasleft());
    }
}
