// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {VerifierBase} from "./VerifierBase.sol";
import {MockToken} from "./mocks/Mocks.sol";
import {QuantumVault} from "../src/QuantumVault.sol";
import {QuantumVaultFactory} from "../src/QuantumVaultFactory.sol";
import {QyronWithdrawalAuth as Auth} from "../src/QyronWithdrawalAuth.sol";

/// Deterministic world matching packages/crypto/scripts/gen-vault-fixtures.ts.
abstract contract VaultBase is VerifierBase {
    address internal constant FACTORY = 0xFac7000000000000000000000000000000000001;
    address internal constant TOKEN = 0x70cE000000000000000000000000000000000002;
    address internal constant ATTACKER = 0xA77AC00000000000000000000000000000000003;
    address internal constant RECIPIENT = address(0xBEEF);
    uint256 internal constant ALICE_KEY = 0xa11ce;
    uint256 internal constant BOB_KEY = 0xb0b;
    uint256 internal constant ETH_CAP = 10 ether;
    uint256 internal constant TOKEN_CAP = 1_000_000 ether;

    address internal alice;
    address internal bob;
    string internal fx;
    QuantumVaultFactory internal factory;
    MockToken internal token;
    QuantumVault internal v0; // alice, key A, index 0
    QuantumVault internal v1; // bob,   key B, index 0
    QuantumVault internal v2; // alice, key A, index 1
    bytes internal pkA;
    bytes internal pkB;

    function setUp() public virtual override {
        super.setUp();
        fx = vm.readFile("test/fixtures/vault.json");
        alice = vm.addr(ALICE_KEY);
        bob = vm.addr(BOB_KEY);
        assertEq(alice, vm.parseJsonAddress(fx, ".addresses.ALICE"));
        pkA = vm.parseJsonBytes(fx, ".pkA");
        pkB = vm.parseJsonBytes(fx, ".pkB");

        deployCodeTo("Mocks.sol:MockToken", TOKEN);
        token = MockToken(TOKEN);
        address[] memory creators = new address[](2);
        creators[0] = alice;
        creators[1] = bob;
        deployCodeTo(
            "QuantumVaultFactory.sol:QuantumVaultFactory", abi.encode(helper, creators, ETH_CAP, TOKEN, TOKEN_CAP), FACTORY
        );
        factory = QuantumVaultFactory(FACTORY);
        vm.setNonce(FACTORY, 1000);

        vm.prank(alice);
        v0 = factory.createVault(pkA, vm.parseJsonBytes(fx, ".popAlice0"));
        vm.prank(bob);
        v1 = factory.createVault(pkB, vm.parseJsonBytes(fx, ".popBob0"));
        vm.prank(alice);
        v2 = factory.createVault(pkA, vm.parseJsonBytes(fx, ".popAlice1"));
        assertEq(address(v0), vm.parseJsonAddress(fx, ".addresses.V0"));
        assertEq(address(v1), vm.parseJsonAddress(fx, ".addresses.V1"));
        assertEq(address(v2), vm.parseJsonAddress(fx, ".addresses.V2"));

        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
        token.mint(alice, 10_000 ether);
        vm.prank(alice);
        token.approve(address(v0), type(uint256).max);
    }

    /// Reads a pre-signed intent from the fixture file. key = JSON path, e.g. ".v0Eth1" or ".v0EthSeq[3]".
    function _intent(string memory key) internal view returns (Auth.Withdrawal memory w, bytes memory pq) {
        w = Auth.Withdrawal({
            asset: vm.parseJsonAddress(fx, string.concat(key, ".asset")),
            recipient: vm.parseJsonAddress(fx, string.concat(key, ".recipient")),
            amount: vm.parseUint(vm.parseJsonString(fx, string.concat(key, ".amount"))),
            nonce: vm.parseUint(vm.parseJsonString(fx, string.concat(key, ".nonce"))),
            deadline: vm.parseUint(vm.parseJsonString(fx, string.concat(key, ".deadline")))
        });
        pq = vm.parseJsonBytes(fx, string.concat(key, ".sig"));
    }

    function _ecdsa(uint256 key, QuantumVault v, Auth.Withdrawal memory w) internal view returns (bytes memory) {
        (uint8 vv, bytes32 r, bytes32 s) = vm.sign(key, v.withdrawalDigest(w));
        return abi.encodePacked(r, s, vv);
    }

    function _seq(uint256 n) internal pure returns (string memory) {
        return string.concat(".v0EthSeq[", vm.toString(n), "]");
    }

    function _depositEth(QuantumVault v, address who, uint256 amt) internal {
        vm.prank(who);
        v.depositETH{value: amt}();
    }
}
