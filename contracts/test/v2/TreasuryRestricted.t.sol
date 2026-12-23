// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {VerifierBase} from "../VerifierBase.sol";
import {QyronKeyRegistry} from "../../src/QyronKeyRegistry.sol";
import {QuantumTreasuryPlusRestrictedFactory as Restricted} from "../../src/v2/QuantumTreasuryPlusRestrictedFactory.sol";
import {QuantumTreasuryPlusFactory as Public} from "../../src/v2/QuantumTreasuryPlusFactory.sol";
import {QuantumTreasuryPlus as Treasury} from "../../src/v2/QuantumTreasuryPlus.sol";

contract CreationRelay {
    function create(Public f, bytes calldata pk, bytes calldata sig) external {
        f.createTreasury(pk, sig);
    }
}

contract ForceTreasuryETH {
    constructor(address payable recipient) payable { selfdestruct(recipient); }
}

contract TreasuryRestrictedTest is VerifierBase {
    address constant FACTORY = 0xFAc7000000000000000000000000000000000003;
    address alice;
    Restricted restricted;
    QyronKeyRegistry registry;
    bytes pk;
    bytes pop;

    function setUp() public override {
        super.setUp();
        alice = vm.addr(0xa11ce);
        registry = new QyronKeyRegistry(helper);
        string memory fx = vm.readFile("test/fixtures/treasury.json");
        pk = vm.parseJsonBytes(fx, ".pkA");
        pop = vm.parseJsonBytes(fx, ".popT0");
        deployCodeTo("QuantumTreasuryPlusRestrictedFactory.sol:QuantumTreasuryPlusRestrictedFactory",
            abi.encode(verifier, registry, alice), FACTORY);
        restricted = Restricted(FACTORY);
        vm.setNonce(FACTORY, 1000);
        vm.deal(alice, 1 ether);
    }

    function test_unauthorized_and_relayer_rejected_before_registration() public {
        vm.expectRevert(Restricted.NotTestOwner.selector);
        restricted.createTreasury("", "");
        vm.prank(address(0xBAD), alice); // tx.origin is deliberately the approved owner
        vm.expectRevert(Restricted.NotTestOwner.selector);
        restricted.createTreasury(pk, pop);
        CreationRelay relay = new CreationRelay();
        vm.prank(alice);
        vm.expectRevert(Restricted.NotTestOwner.selector);
        relay.create(Public(address(restricted)), pk, pop);
        assertEq(restricted.treasuriesOf(alice).length, 0);
    }

    function test_authorized_creation_preserves_owner_cap_and_eth_only() public {
        vm.prank(alice);
        Treasury t = restricted.createTreasury(pk, pop);
        assertEq(t.owner(), alice);
        assertEq(t.factory(), address(restricted));
        assertEq(t.ethCap(), 0.001 ether);
        assertEq(t.maxTokenCap(), 0);
        assertTrue(restricted.isTreasury(address(t)));
        vm.prank(alice);
        t.depositETH{value: 0.001 ether}();
        vm.prank(alice);
        vm.expectRevert(Treasury.CapExceeded.selector);
        t.depositETH{value: 1}();
        vm.deal(address(this), 1 ether);
        vm.expectRevert(Treasury.NotOwner.selector);
        t.depositETH{value: 1}();
        (bool ok,) = address(t).call{value: 1}("");
        assertFalse(ok);
        vm.prank(alice);
        vm.expectRevert(Treasury.UnsupportedAsset.selector);
        t.depositToken(address(verifier), 1);
        new ForceTreasuryETH{value: 1}(payable(address(t)));
        assertEq(address(t).balance, 0.001 ether + 1); // forced ETH is explicitly outside deposit enforcement
    }

    function test_no_alternate_selector_or_owner_parameter_bypass() public {
        bytes memory data = abi.encodeWithSelector(restricted.createTreasury.selector, pk, pop);
        data = bytes.concat(data, abi.encode(alice)); // spoofed trailing owner data
        (bool ok, bytes memory result) = address(restricted).call(data);
        assertFalse(ok);
        assertEq(bytes4(result), Restricted.NotTestOwner.selector);
        (ok,) = address(restricted).call(abi.encodeWithSignature("createTreasuryFor(address,bytes,bytes)", alice, pk, pop));
        assertFalse(ok);
        (ok,) = address(restricted).call(abi.encodeWithSignature("setTestOwner(address)", address(this)));
        assertFalse(ok);
        assertEq(restricted.testOwner(), alice);
    }

    function test_public_and_restricted_are_separate_and_pop_still_required() public {
        Public f = new Public(verifier, registry, 0.001 ether, 0);
        vm.expectRevert(Public.InvalidProofOfPossession.selector); // public caller reaches crypto verification
        f.createTreasury(pk, "");
        vm.prank(alice);
        vm.expectRevert(Public.InvalidProofOfPossession.selector);
        restricted.createTreasury(pk, "");
        assertEq(f.treasuriesOf(alice).length, 0);
        vm.prank(alice);
        Treasury t = restricted.createTreasury(pk, pop);
        assertFalse(f.isTreasury(address(t)));
        assertTrue(restricted.isTreasury(address(t)));
    }

    function test_zero_owner_rejected() public {
        vm.expectRevert(Restricted.InvalidTestOwner.selector);
        new Restricted(verifier, registry, address(0));
    }
}
