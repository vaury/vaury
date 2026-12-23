// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {QyronWithdrawalAuth as Auth} from "../src/QyronWithdrawalAuth.sol";

/// Cross-language vectors: TypeScript (packages/crypto) outputs vs Solidity recomputation.
contract WithdrawalAuthTest is Test {
    function test_cross_language_vectors() public view {
        string memory j = vm.readFile("test/fixtures/auth_vectors.json");
        uint256[] memory cids = vm.parseJsonUintArray(j, ".chainIds");
        address[] memory vaults = vm.parseJsonAddressArray(j, ".vaults");
        address[] memory assets = vm.parseJsonAddressArray(j, ".assets");
        address[] memory recips = vm.parseJsonAddressArray(j, ".recipients");
        uint256[] memory amts = vm.parseJsonUintArray(j, ".amounts");
        uint256[] memory nonces = vm.parseJsonUintArray(j, ".nonces");
        uint256[] memory dls = vm.parseJsonUintArray(j, ".deadlines");
        bytes[] memory pq = vm.parseJsonBytesArray(j, ".pqMessages");
        bytes32[] memory dg = vm.parseJsonBytes32Array(j, ".eip712Digests");
        assertEq(cids.length, 8);
        for (uint256 i; i < cids.length; ++i) {
            Auth.Withdrawal memory w = Auth.Withdrawal(assets[i], recips[i], amts[i], nonces[i], dls[i]);
            bytes memory m = Auth.pqMessage(w, cids[i], vaults[i]);
            assertEq(m.length, 320);
            assertEq(m, pq[i], "pq message mismatch");
            assertEq(Auth.digest(w, cids[i], vaults[i]), dg[i], "eip712 digest mismatch");
        }
    }

    function test_domain_tag_is_ascii_right_padded() public pure {
        assertEq(Auth.PQ_AUTH_DOMAIN_TAG, bytes32(bytes("QYRON.QuantumVault.PQAuth")));
    }

    function test_ecdsa_over_digest_recovers_signer() public {
        (address signer, uint256 pk) = makeAddrAndKey("qyron-owner");
        Auth.Withdrawal memory w = Auth.Withdrawal(address(0), address(0xB0B), 1 ether, 0, 1_800_000_000);
        bytes32 d = Auth.digest(w, block.chainid, address(this));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, d);
        assertEq(ecrecover(d, v, r, s), signer);
        w.amount += 1;
        assertTrue(ecrecover(Auth.digest(w, block.chainid, address(this)), v, r, s) != signer);
    }

    function testFuzz_pq_message_injective_in_amount(uint256 a, uint256 b) public pure {
        vm.assume(a != b);
        Auth.Withdrawal memory x = Auth.Withdrawal(address(0), address(1), a, 0, 1);
        Auth.Withdrawal memory y = Auth.Withdrawal(address(0), address(1), b, 0, 1);
        assertTrue(keccak256(Auth.pqMessage(x, 4663, address(2))) != keccak256(Auth.pqMessage(y, 4663, address(2))));
    }
}
