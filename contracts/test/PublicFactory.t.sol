// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {VaultBase} from "./VaultBase.sol";
import {ForceSend} from "./mocks/Mocks.sol";
import {QuantumVault} from "../src/QuantumVault.sol";
import {QuantumVaultPublicFactory as PublicFactory} from "../src/QuantumVaultPublicFactory.sol";
import {QyronKeyRegistry} from "../src/QyronKeyRegistry.sol";
import {IMLDSAVerifier} from "../src/vendor/fireblocks-mldsa/IMLDSAVerifier.sol";
import {QyronWithdrawalAuth as Auth} from "../src/QyronWithdrawalAuth.sol";

/// Phase 9 public factory. Reuses the alpha world's verifier + registry (as on mainnet) and the
/// unchanged QuantumVault. All signatures are genuine (fixtures from gen-vault-fixtures.ts).
contract PublicFactoryTest is VaultBase {
    address internal constant PFACTORY = 0xFAC7000000000000000000000000000000000002;
    uint256 internal constant CAROL_KEY = 0xca401;
    uint256 internal constant PUBLIC_CAP = 0.001 ether;
    uint256 internal constant SMALL = 0.0001 ether;

    event Withdrawn(address indexed asset, address indexed recipient, uint256 amount, uint256 indexed nonce);
    event VaultCreated(address indexed owner, address indexed vault, bytes32 indexed pkFingerprint, address pkBlob, uint256 index);

    PublicFactory internal pf;
    address internal carol;
    bytes internal pkC;
    QuantumVault internal p0; // carol, key C, index 0

    function setUp() public override {
        super.setUp();
        carol = vm.addr(CAROL_KEY);
        assertEq(carol, vm.parseJsonAddress(fx, ".public.CAROL"));
        assertFalse(factory.isAlphaCreator(carol));
        pkC = vm.parseJsonBytes(fx, ".pkC");
        deployCodeTo(
            "QuantumVaultPublicFactory.sol:QuantumVaultPublicFactory",
            abi.encode(factory.verifier(), factory.registry(), PUBLIC_CAP),
            PFACTORY
        );
        pf = PublicFactory(PFACTORY);
        vm.setNonce(PFACTORY, 1000);
        vm.prank(carol);
        p0 = pf.createVault(pkC, vm.parseJsonBytes(fx, ".public.popCarol0"));
        assertEq(address(p0), vm.parseJsonAddress(fx, ".public.P0"));
        vm.deal(carol, 1 ether);
    }

    function _p(string memory key) internal view returns (Auth.Withdrawal memory, bytes memory) {
        return _intent(string.concat(".public.", key));
    }

    function _copy(Auth.Withdrawal memory w) internal pure returns (Auth.Withdrawal memory) {
        return Auth.Withdrawal(w.asset, w.recipient, w.amount, w.nonce, w.deadline);
    }

    function _fail(QuantumVault v, Auth.Withdrawal memory w, bytes memory e, bytes memory pq, bytes4 err) internal {
        uint256 bal = address(v).balance;
        uint256 n = v.nonce();
        vm.expectRevert(err);
        v.withdraw(w, e, pq);
        assertEq(address(v).balance, bal);
        assertEq(v.nonce(), n);
    }

    // =============================================================== construction & wiring
    function test_reuses_verifier_and_registry_and_is_eth_only() public view {
        assertEq(address(pf.verifier()), address(factory.verifier()));
        assertEq(address(pf.registry()), address(factory.registry()));
        assertEq(pf.ethCap(), PUBLIC_CAP);
        assertEq(p0.owner(), carol);
        assertEq(p0.factory(), PFACTORY);
        assertEq(address(p0.verifier()), address(factory.verifier()));
        assertEq(p0.ethCap(), PUBLIC_CAP);
        assertEq(p0.token(), address(0));
        assertEq(p0.tokenCap(), 0);
        assertEq(p0.pkFingerprint(), keccak256(pkC));
        assertEq(p0.pkBlob(), factory.registry().blobOf(keccak256(pkC)));
        assertEq(p0.pkBlobCodeHash(), p0.pkBlob().codehash);
        assertTrue(pf.isVault(address(p0)));
        assertFalse(factory.isVault(address(p0)));
        assertFalse(pf.isVault(address(v0)));
        assertEq(pf.vaultCount(carol), 1);
        assertEq(pf.vaultsOf(carol)[0], address(p0));
    }

    function test_constructor_rejects_bad_dependencies() public {
        IMLDSAVerifier ver = factory.verifier();
        QyronKeyRegistry reg = factory.registry();
        vm.expectRevert(PublicFactory.InvalidDependency.selector);
        new PublicFactory(ver, reg, 0);
        vm.expectRevert(PublicFactory.InvalidDependency.selector);
        new PublicFactory(IMLDSAVerifier(makeAddr("noCode")), reg, PUBLIC_CAP);
        vm.expectRevert(PublicFactory.InvalidDependency.selector);
        new PublicFactory(ver, QyronKeyRegistry(makeAddr("noCode2")), PUBLIC_CAP);
        // a contract that is not a registry (no HELPER()) reverts the constructor
        vm.expectRevert();
        new PublicFactory(ver, QyronKeyRegistry(address(ver)), PUBLIC_CAP);
    }

    // =============================================================== permissionless enrollment
    function test_permissionless_creation_shares_blob_with_alpha() public {
        vm.expectEmit(PFACTORY);
        emit VaultCreated(alice, vm.parseJsonAddress(fx, ".public.P1"), keccak256(pkA), v0.pkBlob(), 0);
        vm.prank(alice);
        QuantumVault p1 = pf.createVault(pkA, vm.parseJsonBytes(fx, ".public.popAlice0"));
        assertEq(p1.pkBlob(), v0.pkBlob(), "registry dedupes: same key, same blob");
        assertEq(pf.vaultCount(alice), 1);
        assertEq(factory.vaultCount(alice), 2, "alpha state untouched");
    }

    function test_pop_is_bound_to_factory_owner_and_index() public {
        // alpha-factory PoP (same owner, key, index 0) is not valid for the public factory
        vm.prank(alice);
        vm.expectRevert(PublicFactory.InvalidProofOfPossession.selector);
        pf.createVault(pkA, vm.parseJsonBytes(fx, ".popAlice0"));
        // a front-runner copying carol's pk + PoP cannot enroll it for themselves
        vm.prank(bob);
        vm.expectRevert(PublicFactory.InvalidProofOfPossession.selector);
        pf.createVault(pkC, vm.parseJsonBytes(fx, ".public.popCarol0"));
        // carol's index-0 PoP cannot create her index-1 vault
        vm.prank(carol);
        vm.expectRevert(PublicFactory.InvalidProofOfPossession.selector);
        pf.createVault(pkC, vm.parseJsonBytes(fx, ".public.popCarol0"));
        // missing / malformed PoP
        vm.prank(carol);
        vm.expectRevert(PublicFactory.InvalidProofOfPossession.selector);
        pf.createVault(pkC, "");
        assertEq(pf.vaultCount(carol), 1);
        assertEq(pf.vaultCount(bob), 0);
    }

    function test_rejects_malformed_and_degenerate_keys() public {
        vm.startPrank(carol);
        vm.expectRevert(QyronKeyRegistry.InvalidPublicKeyLength.selector);
        pf.createVault(bytes.concat(pkC, hex"00"), "");
        vm.expectRevert(QyronKeyRegistry.InvalidPublicKeyLength.selector);
        pf.createVault("", "");
        bytes memory degenerate = bytes.concat(pkC);
        for (uint256 i = 32; i < 1312; ++i) degenerate[i] = 0;
        vm.expectRevert(QyronKeyRegistry.DegeneratePublicKey.selector);
        pf.createVault(degenerate, "");
        vm.stopPrank();
    }

    // =============================================================== deposits & cap
    function test_deposit_policy() public {
        vm.prank(carol);
        p0.depositETH{value: PUBLIC_CAP}(); // exactly the cap is allowed
        vm.prank(carol);
        vm.expectRevert(QuantumVault.CapExceeded.selector);
        p0.depositETH{value: 1}();
        vm.deal(bob, 1 ether);
        vm.prank(bob);
        vm.expectRevert(QuantumVault.NotOwner.selector);
        p0.depositETH{value: 1}();
        vm.prank(carol);
        vm.expectRevert(QuantumVault.ZeroAmount.selector);
        p0.depositETH{value: 0}();
        vm.prank(carol);
        vm.expectRevert(QuantumVault.UnsupportedAsset.selector);
        p0.depositToken(1);
        vm.prank(carol);
        (bool ok,) = address(p0).call{value: 1}("");
        assertFalse(ok, "plain transfer refused");
        assertEq(address(p0).balance, PUBLIC_CAP);
    }

    /// The cap bounds the vault BALANCE at deposit time, not cumulative deposits: after a withdrawal the
    /// owner may deposit again. Forced ETH can exceed it and stays owner-withdrawable.
    function test_cap_is_balance_cap_and_forced_eth_is_withdrawable() public {
        new ForceSend{value: 0.002 ether}(payable(address(p0)));
        assertEq(p0.balanceOf(address(0)), 0.002 ether);
        vm.prank(carol);
        vm.expectRevert(QuantumVault.CapExceeded.selector);
        p0.depositETH{value: 1}();
        (Auth.Withdrawal memory w, bytes memory pq) = _p("p0Eth");
        p0.withdraw(w, _ecdsa(CAROL_KEY, p0, w), pq);
        assertEq(address(p0).balance, 0.002 ether - SMALL);
    }

    // =============================================================== full lifecycle (Phase 8 shape)
    function test_lifecycle_create_deposit_dual_signature_withdraw() public {
        vm.prank(carol);
        p0.depositETH{value: SMALL}();
        (Auth.Withdrawal memory w, bytes memory pq) = _p("p0Eth");
        bytes memory e = _ecdsa(CAROL_KEY, p0, w);
        uint256 before = RECIPIENT.balance;
        vm.expectEmit(address(p0));
        emit Withdrawn(address(0), RECIPIENT, SMALL, 0);
        vm.prank(makeAddr("relayer")); // authority is the signatures, not msg.sender
        p0.withdraw(w, e, pq);
        assertEq(RECIPIENT.balance - before, SMALL);
        assertEq(address(p0).balance, 0);
        assertEq(p0.nonce(), 1);
        // replay of the exact authorization
        vm.prank(carol);
        p0.depositETH{value: SMALL}();
        _fail(p0, w, e, pq, QuantumVault.BadNonce.selector);
    }

    // =============================================================== withdrawal rejections
    function test_withdrawal_rejections() public {
        vm.prank(carol);
        p0.depositETH{value: SMALL}();
        (Auth.Withdrawal memory w, bytes memory pq) = _p("p0Eth");
        bytes memory e = _ecdsa(CAROL_KEY, p0, w);

        _fail(p0, w, "", pq, QuantumVault.InvalidClassicalSignature.selector); // missing ECDSA
        _fail(p0, w, _ecdsa(BOB_KEY, p0, w), pq, QuantumVault.InvalidClassicalSignature.selector); // unauthorized signer
        _fail(p0, w, e, "", QuantumVault.InvalidPostQuantumSignature.selector); // missing ML-DSA
        bytes memory badPq = bytes.concat(pq);
        badPq[100] ^= 0x01;
        _fail(p0, w, e, badPq, QuantumVault.InvalidPostQuantumSignature.selector); // corrupted ML-DSA
        (, bytes memory pqKeyA) = _p("p0EthKeyA");
        _fail(p0, w, e, pqKeyA, QuantumVault.InvalidPostQuantumSignature.selector); // wrong PQ key
        (, bytes memory pqChain1) = _p("p0EthChain1");
        _fail(p0, w, e, pqChain1, QuantumVault.InvalidPostQuantumSignature.selector); // cross-chain PQ

        Auth.Withdrawal memory w2 = _copy(w); // memory structs alias on assignment
        w2.nonce = 1;
        _fail(p0, w2, _ecdsa(CAROL_KEY, p0, w2), pq, QuantumVault.BadNonce.selector); // skipped nonce
        w2 = _copy(w);
        w2.amount = SMALL + 1;
        _fail(p0, w2, _ecdsa(CAROL_KEY, p0, w2), pq, QuantumVault.InsufficientBalance.selector);
        w2 = _copy(w);
        w2.recipient = ATTACKER;
        _fail(p0, w2, _ecdsa(CAROL_KEY, p0, w2), pq, QuantumVault.InvalidPostQuantumSignature.selector); // redirected

        vm.warp(w.deadline + 1);
        _fail(p0, w, e, pq, QuantumVault.Expired.selector);
    }

    function test_cross_chain_ecdsa_rejected() public {
        vm.prank(carol);
        p0.depositETH{value: SMALL}();
        (Auth.Withdrawal memory w, bytes memory pq) = _p("p0Eth");
        bytes memory e = _ecdsa(CAROL_KEY, p0, w);
        vm.chainId(4663);
        _fail(p0, w, e, pq, QuantumVault.InvalidClassicalSignature.selector);
    }

    /// Same owner and same ML-DSA key on the alpha V0 and public P1: neither half transfers across vaults.
    function test_cross_vault_and_cross_factory_replay_rejected() public {
        vm.prank(alice);
        QuantumVault p1 = pf.createVault(pkA, vm.parseJsonBytes(fx, ".public.popAlice0"));
        vm.prank(alice);
        p1.depositETH{value: SMALL}();
        (Auth.Withdrawal memory w, bytes memory pqV0) = _p("v0EthSmall");
        _fail(p1, w, _ecdsa(ALICE_KEY, v0, w), pqV0, QuantumVault.InvalidClassicalSignature.selector);
        _fail(p1, w, _ecdsa(ALICE_KEY, p1, w), pqV0, QuantumVault.InvalidPostQuantumSignature.selector);
        // carol's P0 authorization on alice's P1
        (Auth.Withdrawal memory wc, bytes memory pqc) = _p("p0Eth");
        _fail(p1, wc, _ecdsa(CAROL_KEY, p0, wc), pqc, QuantumVault.InvalidClassicalSignature.selector);
    }

    function test_verifier_revert_is_not_acceptance() public {
        // the factory has no external call before the PoP check except registry.register / verifier.verify,
        // both fixed immutables; a revert in verify is "not accepted"
        vm.mockCallRevert(address(pf.verifier()), abi.encodeWithSelector(IMLDSAVerifier.verify.selector), "boom");
        vm.prank(carol);
        vm.expectRevert(PublicFactory.InvalidProofOfPossession.selector);
        pf.createVault(pkC, vm.parseJsonBytes(fx, ".public.popCarol0"));
    }

    // =============================================================== fuzz
    function testFuzz_random_pop_never_enrolls(address who, bytes calldata pop) public {
        vm.assume(who != carol);
        vm.prank(who);
        vm.expectRevert(PublicFactory.InvalidProofOfPossession.selector);
        pf.createVault(pkC, pop);
    }

    function testFuzz_random_signatures_never_withdraw(bytes calldata e, bytes calldata pq, address to, uint64 amt) public {
        vm.prank(carol);
        p0.depositETH{value: SMALL}();
        vm.assume(to != address(0) && to != address(p0) && amt > 0 && amt <= SMALL);
        Auth.Withdrawal memory w = Auth.Withdrawal(address(0), to, amt, 0, block.timestamp + 1);
        vm.expectRevert();
        p0.withdraw(w, e, pq);
        assertEq(address(p0).balance, SMALL);
        assertEq(p0.nonce(), 0);
    }
}
