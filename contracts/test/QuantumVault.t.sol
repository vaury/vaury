// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {VaultBase} from "./VaultBase.sol";
import {MockToken, ReentrantRecipient, ForceSend} from "./mocks/Mocks.sol";
import {QuantumVault} from "../src/QuantumVault.sol";
import {QuantumVaultFactory} from "../src/QuantumVaultFactory.sol";
import {QyronKeyRegistry} from "../src/QyronKeyRegistry.sol";
import {MLDSA44Verifier} from "../src/vendor/fireblocks-mldsa/MLDSA44Verifier.sol";
import {QyronWithdrawalAuth as Auth} from "../src/QyronWithdrawalAuth.sol";

contract QuantumVaultTest is VaultBase {
    event Withdrawn(address indexed asset, address indexed recipient, uint256 amount, uint256 indexed nonce);
    event Deposited(address indexed asset, address indexed from, uint256 amount);

    // =============================================================== creation & key binding
    function test_factory_deploys_genuine_verifier_and_registry() public {
        MLDSA44Verifier ref = new MLDSA44Verifier(helper);
        assertEq(address(factory.verifier()).codehash, address(ref).codehash, "verifier is the pinned bytecode");
        assertEq(address(factory.registry().HELPER()), helper);
    }

    function test_vault_binding_and_public_info() public view {
        assertEq(v0.owner(), alice);
        assertEq(v0.factory(), FACTORY);
        assertEq(address(v0.verifier()), address(factory.verifier()));
        assertEq(v0.pkFingerprint(), keccak256(pkA));
        address blob = factory.registry().blobOf(keccak256(pkA));
        assertEq(v0.pkBlob(), blob);
        assertEq(v0.pkBlobCodeHash(), blob.codehash);
        assertEq(blob.code, factory.registry().prepare(pkA), "blob is on-chain prepare(pk)");
        assertEq(v0.nonce(), 0);
        assertEq(v0.ethCap(), ETH_CAP);
        assertEq(v0.token(), TOKEN);
        assertTrue(factory.isVault(address(v0)) && factory.isVault(address(v1)) && factory.isVault(address(v2)));
        assertEq(factory.vaultCount(alice), 2);
        assertEq(factory.vaultsOf(alice)[1], address(v2));
        // same key, two vaults: one shared blob, distinct vaults
        assertEq(v2.pkBlob(), v0.pkBlob());
    }

    function test_create_rejects_non_alpha_creator() public {
        address eve = makeAddr("eve");
        vm.prank(eve);
        vm.expectRevert(QuantumVaultFactory.NotAlphaCreator.selector);
        factory.createVault(pkA, vm.parseJsonBytes(fx, ".popAlice0"));
    }

    function test_create_rejects_wrong_or_replayed_proof_of_possession() public {
        // alice's index-0 PoP replayed for her next vault (index 2)
        vm.prank(alice);
        vm.expectRevert(QuantumVaultFactory.InvalidProofOfPossession.selector);
        factory.createVault(pkA, vm.parseJsonBytes(fx, ".popAlice0"));
        // bob's PoP used by alice
        vm.prank(alice);
        vm.expectRevert(QuantumVaultFactory.InvalidProofOfPossession.selector);
        factory.createVault(pkB, vm.parseJsonBytes(fx, ".popBob0"));
        // malformed PoP
        vm.prank(alice);
        vm.expectRevert(QuantumVaultFactory.InvalidProofOfPossession.selector);
        factory.createVault(pkA, hex"00");
    }

    function test_create_rejects_malformed_and_degenerate_keys() public {
        vm.startPrank(alice);
        vm.expectRevert(QyronKeyRegistry.InvalidPublicKeyLength.selector);
        factory.createVault(bytes.concat(pkA, hex"00"), "");
        bytes memory degenerate = bytes.concat(pkA);
        for (uint256 i = 32; i < 1312; ++i) degenerate[i] = 0;
        vm.expectRevert(QyronKeyRegistry.DegeneratePublicKey.selector);
        factory.createVault(degenerate, "");
        vm.stopPrank();
    }

    // =============================================================== deposits
    function test_deposit_eth_by_owner() public {
        vm.expectEmit(address(v0));
        emit Deposited(address(0), alice, 2 ether);
        _depositEth(v0, alice, 2 ether);
        assertEq(v0.balanceOf(address(0)), 2 ether);
    }

    function test_deposit_restrictions() public {
        vm.prank(bob);
        vm.expectRevert(QuantumVault.NotOwner.selector);
        v0.depositETH{value: 1 ether}();
        vm.prank(alice);
        vm.expectRevert(QuantumVault.ZeroAmount.selector);
        v0.depositETH{value: 0}();
        vm.prank(alice);
        vm.expectRevert(QuantumVault.CapExceeded.selector);
        v0.depositETH{value: ETH_CAP + 1}();
        // plain transfer refused
        vm.prank(alice);
        (bool ok,) = address(v0).call{value: 1 ether}("");
        assertFalse(ok);
    }

    function test_deposit_token_modes() public {
        vm.prank(alice);
        v0.depositToken(500 ether);
        assertEq(v0.balanceOf(TOKEN), 500 ether);

        token.setMode(MockToken.Mode.NoReturn); // USDT-style: accepted
        vm.prank(alice);
        v0.depositToken(1 ether);
        assertEq(v0.balanceOf(TOKEN), 501 ether);

        MockToken.Mode[4] memory bad =
            [MockToken.Mode.ReturnFalse, MockToken.Mode.FeeOnTransfer, MockToken.Mode.Revert, MockToken.Mode.LyingBalance];
        for (uint256 i; i < bad.length; ++i) {
            token.setMode(bad[i]);
            vm.prank(alice);
            vm.expectRevert(QuantumVault.UnsupportedTokenBehavior.selector);
            v0.depositToken(1 ether);
        }
        assertEq(v0.balanceOf(TOKEN), 501 ether, "failed deposits did not change accounting");
    }

    function test_deposit_token_reentrancy_blocked() public {
        token.setMode(MockToken.Mode.Reenter);
        token.setReenterTarget(address(v0));
        vm.prank(alice);
        vm.expectRevert(QuantumVault.UnsupportedTokenBehavior.selector); // inner Reentrancy bubbles as failed call
        v0.depositToken(1 ether);
    }

    function test_deposit_token_cap_and_owner() public {
        vm.prank(bob);
        vm.expectRevert(QuantumVault.NotOwner.selector);
        v0.depositToken(1);
        token.mint(alice, TOKEN_CAP);
        vm.prank(alice);
        vm.expectRevert(QuantumVault.CapExceeded.selector);
        v0.depositToken(TOKEN_CAP + 1);
    }

    // =============================================================== valid withdrawals
    function test_withdraw_eth_valid() public {
        _depositEth(v0, alice, 5 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Eth1");
        vm.expectEmit(address(v0));
        emit Withdrawn(address(0), RECIPIENT, 1 ether, 0);
        v0.withdraw(w, _ecdsa(ALICE_KEY, v0, w), pq);
        assertEq(RECIPIENT.balance, 1 ether);
        assertEq(address(v0).balance, 4 ether);
        assertEq(v0.nonce(), 1);
    }

    function test_withdraw_sequence_of_nonces() public {
        _depositEth(v0, alice, 5 ether);
        for (uint256 n; n < 10; ++n) {
            (Auth.Withdrawal memory w, bytes memory pq) = _intent(_seq(n));
            v0.withdraw(w, _ecdsa(ALICE_KEY, v0, w), pq);
        }
        assertEq(RECIPIENT.balance, 1 ether);
        assertEq(v0.nonce(), 10);
    }

    function test_withdraw_token_valid_and_noreturn() public {
        vm.prank(alice);
        v0.depositToken(500 ether);
        token.setMode(MockToken.Mode.NoReturn);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Token");
        v0.withdraw(w, _ecdsa(ALICE_KEY, v0, w), pq);
        assertEq(token.balanceOf(RECIPIENT), 100 ether);
        assertEq(v0.balanceOf(TOKEN), 400 ether);
    }

    function test_withdraw_token_hostile_modes_revert_without_state_change() public {
        vm.prank(alice);
        v0.depositToken(500 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Token");
        bytes memory sig = _ecdsa(ALICE_KEY, v0, w);
        MockToken.Mode[4] memory bad =
            [MockToken.Mode.ReturnFalse, MockToken.Mode.FeeOnTransfer, MockToken.Mode.Revert, MockToken.Mode.LyingBalance];
        for (uint256 i; i < bad.length; ++i) {
            token.setMode(bad[i]);
            vm.expectRevert(QuantumVault.UnsupportedTokenBehavior.selector);
            v0.withdraw(w, sig, pq);
            assertEq(v0.nonce(), 0);
        }
        token.setMode(MockToken.Mode.Normal);
        v0.withdraw(w, sig, pq); // the same authorization still works once the token behaves
        assertEq(token.balanceOf(RECIPIENT), 100 ether);
    }

    // =============================================================== authorization failures
    /// memory structs alias on assignment; always mutate a copy
    function _cp(Auth.Withdrawal memory w) internal pure returns (Auth.Withdrawal memory) {
        return Auth.Withdrawal(w.asset, w.recipient, w.amount, w.nonce, w.deadline);
    }

    function _expectFail(QuantumVault v, Auth.Withdrawal memory w, bytes memory e, bytes memory pq, bytes4 err) internal {
        uint256 nonceBefore = v.nonce();
        uint256 balBefore = address(v).balance;
        vm.expectRevert(err);
        v.withdraw(w, e, pq);
        assertEq(v.nonce(), nonceBefore, "nonce unchanged");
        assertEq(address(v).balance, balBefore, "balance unchanged");
    }

    function test_reject_invalid_pq_signature_bytes() public {
        _depositEth(v0, alice, 5 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Eth1");
        bytes memory e = _ecdsa(ALICE_KEY, v0, w);
        pq[100] = bytes1(uint8(pq[100]) ^ 1);
        _expectFail(v0, w, e, pq, QuantumVault.InvalidPostQuantumSignature.selector);
        _expectFail(v0, w, e, "", QuantumVault.InvalidPostQuantumSignature.selector);
        _expectFail(v0, w, e, new bytes(2420), QuantumVault.InvalidPostQuantumSignature.selector);
    }

    function test_reject_wrong_pq_key() public {
        _depositEth(v0, alice, 5 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0EthKeyB");
        _expectFail(v0, w, _ecdsa(ALICE_KEY, v0, w), pq, QuantumVault.InvalidPostQuantumSignature.selector);
    }

    function test_compromised_ecdsa_alone_cannot_withdraw() public {
        _depositEth(v0, alice, 5 ether);
        Auth.Withdrawal memory w = Auth.Withdrawal(address(0), makeAddr("thief"), 5 ether, 0, 2_000_000_000);
        _expectFail(v0, w, _ecdsa(ALICE_KEY, v0, w), "", QuantumVault.InvalidPostQuantumSignature.selector);
    }

    function test_pq_key_alone_cannot_withdraw() public {
        _depositEth(v0, alice, 5 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Eth1");
        _expectFail(v0, w, _ecdsa(BOB_KEY, v0, w), pq, QuantumVault.InvalidClassicalSignature.selector);
        _expectFail(v0, w, "", pq, QuantumVault.InvalidClassicalSignature.selector);
    }

    function test_reject_malleable_or_malformed_ecdsa() public {
        _depositEth(v0, alice, 5 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Eth1");
        (uint8 vv, bytes32 r, bytes32 s) = vm.sign(ALICE_KEY, v0.withdrawalDigest(w));
        uint256 n = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;
        bytes memory highS = abi.encodePacked(r, bytes32(n - uint256(s)), vv == 27 ? uint8(28) : uint8(27));
        _expectFail(v0, w, highS, pq, QuantumVault.InvalidClassicalSignature.selector);
        _expectFail(v0, w, abi.encodePacked(r, s), pq, QuantumVault.InvalidClassicalSignature.selector);
        _expectFail(v0, w, abi.encodePacked(r, s, uint8(vv - 27)), pq, QuantumVault.InvalidClassicalSignature.selector);
    }

    function test_reject_expired() public {
        _depositEth(v0, alice, 5 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Eth1");
        bytes memory e = _ecdsa(ALICE_KEY, v0, w);
        vm.warp(w.deadline + 1);
        _expectFail(v0, w, e, pq, QuantumVault.Expired.selector);
        vm.warp(w.deadline); // inclusive
        v0.withdraw(w, e, pq);
    }

    function test_reject_replay_and_nonce_skip() public {
        _depositEth(v0, alice, 5 ether);
        (Auth.Withdrawal memory w0, bytes memory p0) = _intent(_seq(0));
        (Auth.Withdrawal memory w1, bytes memory p1) = _intent(_seq(1));
        bytes memory e0 = _ecdsa(ALICE_KEY, v0, w0);
        bytes memory e1 = _ecdsa(ALICE_KEY, v0, w1);
        _expectFail(v0, w1, e1, p1, QuantumVault.BadNonce.selector); // out of order
        v0.withdraw(w0, e0, p0);
        _expectFail(v0, w0, e0, p0, QuantumVault.BadNonce.selector); // replay
        v0.withdraw(w1, e1, p1); // now in order
        assertEq(v0.nonce(), 2);
        // nonce field manipulated to the current value: PQ signature no longer matches
        Auth.Withdrawal memory w = _cp(w0);
        w.nonce = 2;
        _expectFail(v0, w, _ecdsa(ALICE_KEY, v0, w), p0, QuantumVault.InvalidPostQuantumSignature.selector);
    }

    function test_reject_modified_recipient_amount_asset_deadline() public {
        _depositEth(v0, alice, 5 ether);
        vm.prank(alice);
        v0.depositToken(500 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Eth1");
        Auth.Withdrawal memory m;

        m = _cp(w);
        m.recipient = makeAddr("attacker");
        _expectFail(v0, m, _ecdsa(ALICE_KEY, v0, m), pq, QuantumVault.InvalidPostQuantumSignature.selector);
        m = _cp(w);
        m.amount = 2 ether;
        _expectFail(v0, m, _ecdsa(ALICE_KEY, v0, m), pq, QuantumVault.InvalidPostQuantumSignature.selector);
        m = _cp(w);
        m.asset = TOKEN;
        _expectFail(v0, m, _ecdsa(ALICE_KEY, v0, m), pq, QuantumVault.InvalidPostQuantumSignature.selector);
        m = _cp(w);
        m.deadline = w.deadline + 1;
        _expectFail(v0, m, _ecdsa(ALICE_KEY, v0, m), pq, QuantumVault.InvalidPostQuantumSignature.selector);
        // ECDSA signed for the original, submitted with a modified recipient
        m = _cp(w);
        m.recipient = makeAddr("attacker");
        _expectFail(v0, m, _ecdsa(ALICE_KEY, v0, w), pq, QuantumVault.InvalidClassicalSignature.selector);
    }

    function test_reject_cross_vault_replay() public {
        _depositEth(v0, alice, 5 ether);
        _depositEth(v2, alice, 5 ether);
        // same owner, same PQ key, valid for v2 -> rejected by v0
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v2Eth1");
        _expectFail(v0, w, _ecdsa(ALICE_KEY, v0, w), pq, QuantumVault.InvalidPostQuantumSignature.selector);
        // and the genuine use on v2 succeeds without affecting v0
        v2.withdraw(w, _ecdsa(ALICE_KEY, v2, w), pq);
        assertEq(address(v0).balance, 5 ether);
        assertEq(address(v2).balance, 4 ether);
        assertEq(v0.nonce(), 0);
    }

    function test_reject_cross_chain_replay() public {
        _depositEth(v0, alice, 5 ether);
        (Auth.Withdrawal memory w, bytes memory pqLocal) = _intent(".v0Eth1");
        (, bytes memory pqChain1) = _intent(".v0EthChain1");
        // chain-1 PQ signature on this chain fails
        _expectFail(v0, w, _ecdsa(ALICE_KEY, v0, w), pqChain1, QuantumVault.InvalidPostQuantumSignature.selector);
        // the same contract state "on chain 1": local signature fails, chain-1 signature works
        vm.chainId(1);
        _expectFail(v0, w, _ecdsa(ALICE_KEY, v0, w), pqLocal, QuantumVault.InvalidPostQuantumSignature.selector);
        v0.withdraw(w, _ecdsa(ALICE_KEY, v0, w), pqChain1);
    }

    function test_reject_insufficient_balance_and_boundaries() public {
        _depositEth(v0, alice, 0.5 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Eth1");
        _expectFail(v0, w, _ecdsa(ALICE_KEY, v0, w), pq, QuantumVault.InsufficientBalance.selector);
        Auth.Withdrawal memory m = _cp(w);
        m.amount = type(uint256).max;
        _expectFail(v0, m, "", pq, QuantumVault.InsufficientBalance.selector);
        m = _cp(w);
        m.nonce = type(uint256).max;
        _expectFail(v0, m, "", pq, QuantumVault.BadNonce.selector);
        m = _cp(w);
        m.amount = 0;
        _expectFail(v0, m, "", pq, QuantumVault.ZeroAmount.selector);
        m = _cp(w);
        m.recipient = address(0);
        _expectFail(v0, m, "", pq, QuantumVault.BadRecipient.selector);
        m.recipient = address(v0);
        _expectFail(v0, m, "", pq, QuantumVault.BadRecipient.selector);
        m = _cp(w);
        m.asset = makeAddr("randomToken");
        _expectFail(v0, m, "", pq, QuantumVault.UnsupportedAsset.selector);
    }

    function test_key_data_code_hash_mismatch_blocks_withdrawal() public {
        _depositEth(v0, alice, 5 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Eth1");
        bytes memory e = _ecdsa(ALICE_KEY, v0, w);
        address blob = v0.pkBlob();
        bytes memory original = blob.code;
        bytes memory swapped = factory.registry().prepare(pkB); // a genuine blob of another key
        vm.etch(blob, swapped);
        _expectFail(v0, w, e, pq, QuantumVault.KeyDataMismatch.selector);
        vm.etch(blob, original);
        v0.withdraw(w, e, pq);
    }

    // =============================================================== adversarial
    function test_recipient_revert_rolls_back_nonce_and_allows_retry() public {
        _depositEth(v0, alice, 5 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0EthToAttacker");
        bytes memory e = _ecdsa(ALICE_KEY, v0, w);
        vm.etch(ATTACKER, hex"5f5ffd"); // unconditional REVERT
        _expectFail(v0, w, e, pq, QuantumVault.TransferFailed.selector);
        vm.etch(ATTACKER, hex"00");
        v0.withdraw(w, e, pq);
        assertEq(v0.nonce(), 1);
        assertEq(ATTACKER.balance, w.amount);
    }

    function test_out_of_gas_authorization_attempt_does_not_consume_nonce() public {
        _depositEth(v0, alice, 5 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Eth1");
        bytes memory e = _ecdsa(ALICE_KEY, v0, w);
        (bool ok,) = address(v0).call{gas: 100_000}(abi.encodeCall(v0.withdraw, (w, e, pq)));
        assertFalse(ok);
        assertEq(v0.nonce(), 0);
        assertEq(address(v0).balance, 5 ether);
        v0.withdraw(w, e, pq);
        assertEq(v0.nonce(), 1);
    }

    function test_reentrant_recipient_cannot_double_withdraw() public {
        _depositEth(v0, alice, 5 ether);
        deployCodeTo("Mocks.sol:ReentrantRecipient", ATTACKER);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0EthToAttacker");
        bytes memory e = _ecdsa(ALICE_KEY, v0, w);
        ReentrantRecipient(payable(ATTACKER)).arm(v0, w, e, pq);
        _expectFail(v0, w, e, pq, QuantumVault.TransferFailed.selector);
        assertEq(ATTACKER.balance, 0);
    }

    function test_front_running_cannot_redirect_funds() public {
        _depositEth(v0, alice, 5 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Eth1");
        bytes memory e = _ecdsa(ALICE_KEY, v0, w);
        // a mempool observer copies the calldata and submits first
        vm.prank(makeAddr("frontrunner"));
        v0.withdraw(w, e, pq);
        assertEq(RECIPIENT.balance, 1 ether, "funds still went to the signed recipient");
        vm.prank(alice);
        vm.expectRevert(QuantumVault.BadNonce.selector);
        v0.withdraw(w, e, pq);
    }

    function test_forced_eth_is_owner_withdrawable_and_cap_never_blocks_withdrawal() public {
        new ForceSend{value: ETH_CAP + 1 ether}(payable(address(v0)));
        assertEq(v0.balanceOf(address(0)), ETH_CAP + 1 ether);
        vm.prank(alice);
        vm.expectRevert(QuantumVault.CapExceeded.selector);
        v0.depositETH{value: 1}();
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Eth1");
        v0.withdraw(w, _ecdsa(ALICE_KEY, v0, w), pq);
        assertEq(RECIPIENT.balance, 1 ether);
    }

    function test_unsolicited_tokens_are_owner_withdrawable() public {
        token.mint(address(v0), 100 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Token");
        v0.withdraw(w, _ecdsa(ALICE_KEY, v0, w), pq);
        assertEq(token.balanceOf(RECIPIENT), 100 ether);
    }

    function test_no_admin_rotation_or_recovery_entry_points() public {
        _depositEth(v0, alice, 5 ether);
        string[8] memory sigs = [
            "transferOwnership(address)",
            "setOwner(address)",
            "rotateKey(bytes)",
            "setKey(address)",
            "emergencyWithdraw()",
            "recover(address)",
            "upgradeTo(address)",
            "setVerifier(address)"
        ];
        for (uint256 i; i < sigs.length; ++i) {
            vm.prank(alice);
            (bool ok,) = address(v0).call(abi.encodeWithSignature(sigs[i], alice));
            assertFalse(ok, sigs[i]);
            vm.prank(alice);
            (ok,) = address(factory).call(abi.encodeWithSignature(sigs[i], alice));
            assertFalse(ok, sigs[i]);
        }
        assertEq(address(v0).balance, 5 ether);
    }

    function test_total_loss_of_pq_key_locks_funds() public {
        _depositEth(v0, alice, 5 ether);
        // owner still holds the wallet key but lost the PQ seed and backup: no path exists
        Auth.Withdrawal memory w = Auth.Withdrawal(address(0), alice, 5 ether, 0, 2_000_000_000);
        bytes memory e = _ecdsa(ALICE_KEY, v0, w);
        _expectFail(v0, w, e, "", QuantumVault.InvalidPostQuantumSignature.selector);
        _expectFail(v0, w, e, new bytes(2420), QuantumVault.InvalidPostQuantumSignature.selector);
        assertEq(address(v0).balance, 5 ether, "locked by design: no recovery bypass");
    }

    function test_independent_vaults() public {
        _depositEth(v0, alice, 3 ether);
        _depositEth(v1, bob, 4 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v1Eth1");
        v1.withdraw(w, _ecdsa(BOB_KEY, v1, w), pq);
        assertEq(address(v1).balance, 3 ether);
        assertEq(address(v0).balance, 3 ether);
        // bob's authorization cannot touch alice's vault
        _expectFail(v0, w, _ecdsa(BOB_KEY, v0, w), pq, QuantumVault.InvalidClassicalSignature.selector);
    }

    function testFuzz_random_signatures_never_withdraw(bytes calldata e, bytes calldata pq, address recipient, uint96 amount)
        public
    {
        _depositEth(v0, alice, 5 ether);
        vm.assume(recipient != address(0) && recipient != address(v0) && amount > 0 && amount <= 5 ether);
        Auth.Withdrawal memory w = Auth.Withdrawal(address(0), recipient, amount, 0, 2_000_000_000);
        vm.expectRevert();
        v0.withdraw(w, e, pq);
        assertEq(address(v0).balance, 5 ether);
        assertEq(v0.nonce(), 0);
    }

    function testFuzz_valid_pq_with_any_other_intent_fails(address recipient, uint96 amount, uint64 deadline) public {
        _depositEth(v0, alice, 5 ether);
        (Auth.Withdrawal memory w, bytes memory pq) = _intent(".v0Eth1");
        vm.assume(recipient != address(0) && recipient != address(v0) && amount > 0 && amount <= 5 ether);
        vm.assume(deadline >= block.timestamp);
        Auth.Withdrawal memory m = Auth.Withdrawal(address(0), recipient, amount, 0, deadline);
        vm.assume(keccak256(abi.encode(m)) != keccak256(abi.encode(w)));
        bytes memory e = _ecdsa(ALICE_KEY, v0, m);
        vm.expectRevert(QuantumVault.InvalidPostQuantumSignature.selector);
        v0.withdraw(m, e, pq);
    }
}
