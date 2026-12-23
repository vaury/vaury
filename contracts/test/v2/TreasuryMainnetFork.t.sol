// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test, console2} from "forge-std/Test.sol";
import {QyronKeyRegistry} from "../../src/QyronKeyRegistry.sol";
import {IMLDSAVerifier} from "../../src/vendor/fireblocks-mldsa/IMLDSAVerifier.sol";
import {QuantumTreasuryPlus as Treasury} from "../../src/v2/QuantumTreasuryPlus.sol";
import {QuantumTreasuryPlusFactory as TFactory} from "../../src/v2/QuantumTreasuryPlusFactory.sol";
import {QuantumTreasuryPlusRestrictedFactory as Restricted} from "../../src/v2/QuantumTreasuryPlusRestrictedFactory.sol";
import {QyronTreasuryAuth as Auth} from "../../src/v2/QyronTreasuryAuth.sol";

/// Phase 2.7A.2: Treasury+ against the REAL Phase 7 verifier and registry on a READ-ONLY local fork of Robinhood
/// Chain (4663). Nothing is broadcast: every transaction runs in Forge's in-memory fork. Opt-in:
///   QYRON_FORK_RPC=https://rpc.mainnet.chain.robinhood.com forge test --match-contract TreasuryMainnetFork -vv
/// Without QYRON_FORK_RPC the test is reported as SKIPPED (never as passed). Fixtures: packages/crypto
/// scripts/gen-treasury-fork-fixtures.ts (public test keys; regenerate when expired).
contract TreasuryMainnetForkTest is Test {
    address internal constant VERIFIER = 0x24D4bCd682dc47b081Cfe49281B7E6E6b5A53FD7;
    address internal constant REGISTRY = 0x6985bF95a702CDc20e4D0C56cafA55d6B907D557;
    uint256 internal constant ALICE_KEY = 0xa11ce;
    uint256 internal constant AGENT_KEY = 0xa9e47;
    address internal constant R1 = address(0xBEEF);

    string internal fx;

    function _ecdsa(Treasury t, bytes32 structHash) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ALICE_KEY, t.authDigest(structHash));
        return abi.encodePacked(r, s, v);
    }

    function test_fork_mainnet_treasury_lifecycle_and_gas() public {
        _lifecycle(false);
    }

    function test_fork_mainnet_restricted_lifecycle_and_gas() public {
        _lifecycle(true);
    }

    function _lifecycle(bool restricted) internal {
        string memory rpc = vm.envOr("QYRON_FORK_RPC", string(""));
        if (bytes(rpc).length == 0) vm.skip(true);
        uint256 forkBlock = vm.envOr("QYRON_FORK_BLOCK", uint256(0));
        if (forkBlock == 0) vm.createSelectFork(rpc);
        else vm.createSelectFork(rpc, forkBlock);
        assertEq(block.chainid, 4663);
        console2.log("requested RPC fork block (0 means latest)", forkBlock);
        console2.log("EVM block.number (Arbitrum L1 origin)", block.number);
        fx = vm.readFile("test/fixtures/treasury.4663.json");
        if (block.timestamp + 1 days > vm.parseUint(vm.parseJsonString(fx, ".deadline"))) {
            console2.log("fork fixtures expired: regenerate with gen-treasury-fork-fixtures.ts");
            vm.skip(true);
        }
        address alice = vm.addr(ALICE_KEY);
        address agent = vm.addr(AGENT_KEY);

        // Constructor gates on 4663: pinned dependencies, ETH only, cap ceiling.
        vm.expectRevert(TFactory.MainnetLimitExceeded.selector);
        new TFactory(IMLDSAVerifier(VERIFIER), QyronKeyRegistry(REGISTRY), 0.001 ether + 1, 0);
        vm.expectRevert(TFactory.MainnetLimitExceeded.selector);
        new TFactory(IMLDSAVerifier(VERIFIER), QyronKeyRegistry(REGISTRY), 0.001 ether, 1);
        vm.expectRevert(TFactory.InvalidDependency.selector);
        new TFactory(IMLDSAVerifier(REGISTRY), QyronKeyRegistry(REGISTRY), 0.001 ether, 0);
        uint256 g = gasleft();
        TFactory probe = restricted
            ? TFactory(address(new Restricted(IMLDSAVerifier(VERIFIER), QyronKeyRegistry(REGISTRY), alice)))
            : new TFactory(IMLDSAVerifier(VERIFIER), QyronKeyRegistry(REGISTRY), 0.001 ether, 0);
        console2.log("gas factory deploy (execution, excl. 21000 + calldata)", g - gasleft());
        console2.log("factory runtime bytes", address(probe).code.length);
        console2.logBytes32(address(probe).codehash);

        address tfAddr = vm.parseJsonAddress(fx, ".addresses.TFACTORY");
        if (restricted) {
            deployCodeTo("QuantumTreasuryPlusRestrictedFactory.sol:QuantumTreasuryPlusRestrictedFactory",
                abi.encode(IMLDSAVerifier(VERIFIER), QyronKeyRegistry(REGISTRY), alice), tfAddr);
        } else {
            deployCodeTo("QuantumTreasuryPlusFactory.sol:QuantumTreasuryPlusFactory",
                abi.encode(IMLDSAVerifier(VERIFIER), QyronKeyRegistry(REGISTRY), 0.001 ether, 0), tfAddr);
        }
        TFactory tf = TFactory(tfAddr);
        vm.setNonce(tfAddr, 1000);
        vm.deal(alice, 1 ether);
        vm.deal(agent, 1 ether);

        if (restricted) {
            vm.prank(agent);
            vm.expectRevert(Restricted.NotTestOwner.selector);
            tf.createTreasury("", "");
            assertEq(Restricted(address(tf)).testOwner(), alice);
        }
        vm.prank(alice);
        g = gasleft();
        Treasury t = tf.createTreasury(vm.parseJsonBytes(fx, ".pkA"), vm.parseJsonBytes(fx, ".popT0"));
        console2.log("gas createTreasury (real mainnet verifier + registry)", g - gasleft());
        assertEq(address(t), vm.parseJsonAddress(fx, ".addresses.T0"));
        assertEq(address(t.verifier()), VERIFIER);
        assertEq(t.ethCap(), 0.001 ether);
        assertEq(t.maxTokenCap(), 0);

        // ETH only: no ERC-20 can ever be approved (cap must be > 0 and <= maxTokenCap = 0).
        vm.expectRevert(Treasury.CapExceeded.selector);
        t.addAsset(Auth.AddAsset({token: VERIFIER, cap: 1, nonce: 0, deadline: block.timestamp + 1}), "", "");

        vm.startPrank(alice);
        vm.expectRevert(Treasury.CapExceeded.selector);
        t.depositETH{value: 0.001 ether + 1}();
        g = gasleft();
        t.depositETH{value: 0.001 ether}();
        console2.log("gas depositETH", g - gasleft());
        vm.stopPrank();

        address[] memory rs = new address[](1);
        rs[0] = R1;
        Auth.SetAllowance memory a = Auth.SetAllowance({
            allowanceId: 0, agent: agent, asset: address(0), maxPerTx: 0.0002 ether, periodCap: 0.0005 ether,
            periodSeconds: 86_400, totalCap: 0.001 ether, expiry: vm.parseUint(vm.parseJsonString(fx, ".expiry")),
            recipients: rs, nonce: 0, deadline: vm.parseUint(vm.parseJsonString(fx, ".deadline"))
        });
        assertEq(Auth.hash(a), vm.parseJsonBytes32(fx, ".allowance.structHash")); // TS <-> Solidity parity
        g = gasleft();
        t.setAllowance(a, _ecdsa(t, Auth.hash(a)), vm.parseJsonBytes(fx, ".allowance.sig"));
        console2.log("gas setAllowance (dual signature, real verifier)", g - gasleft());

        // Direct agent spend is bounded only by on-chain limits (the Guard is not in this path).
        vm.startPrank(agent);
        vm.expectRevert(Treasury.PerTxCapExceeded.selector);
        t.agentSpend(0, R1, 0.0002 ether + 1);
        vm.expectRevert(Treasury.BadRecipient.selector);
        t.agentSpend(0, address(0xCAFE), 1);
        g = gasleft();
        t.agentSpend(0, R1, 0.0002 ether);
        console2.log("gas agentSpend", g - gasleft());
        vm.stopPrank();

        // Emergency: freeze stops the agent; the owner's dual-signed withdrawal still works.
        vm.prank(alice);
        g = gasleft();
        t.freeze();
        console2.log("gas freeze", g - gasleft());
        vm.prank(agent);
        vm.expectRevert(Treasury.TreasuryFrozen.selector);
        t.agentSpend(0, R1, 1);
        Auth.Withdraw memory w = Auth.Withdraw({asset: address(0), recipient: R1, amount: 0.0008 ether, nonce: 1,
            deadline: vm.parseUint(vm.parseJsonString(fx, ".deadline"))});
        assertEq(Auth.hash(w), vm.parseJsonBytes32(fx, ".withdraw.structHash"));
        uint256 before = R1.balance;
        g = gasleft();
        t.withdraw(w, _ecdsa(t, Auth.hash(w)), vm.parseJsonBytes(fx, ".withdraw.sig"));
        console2.log("gas withdraw (dual signature, while frozen)", g - gasleft());
        assertEq(R1.balance - before, 0.0008 ether);
        assertEq(address(t).balance, 0);
        vm.prank(alice);
        g = gasleft();
        t.revokeAllowance(0);
        console2.log("gas revokeAllowance", g - gasleft());
    }
}
