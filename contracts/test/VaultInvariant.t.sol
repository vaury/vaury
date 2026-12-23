// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {VaultBase} from "./VaultBase.sol";
import {ForceSend} from "./mocks/Mocks.sol";
import {QuantumVault} from "../src/QuantumVault.sol";
import {QyronWithdrawalAuth as Auth} from "../src/QyronWithdrawalAuth.sol";

contract VaultHandler is Test {
    QuantumVault internal immutable v;
    address internal immutable owner;
    uint256 internal immutable ownerKey;
    address internal immutable recipient;
    Auth.Withdrawal[] internal seq;
    bytes[] internal seqPq;

    uint256 public deposited;
    uint256 public forced;
    uint256 public withdrawn;
    uint256 public successes;
    bool public broken; // set if any unauthorized or replayed withdrawal ever succeeds

    constructor(QuantumVault v_, address owner_, uint256 key_, Auth.Withdrawal[] memory s, bytes[] memory p) {
        v = v_;
        owner = owner_;
        ownerKey = key_;
        recipient = s[0].recipient;
        for (uint256 i; i < s.length; ++i) {
            seq.push(s[i]);
            seqPq.push(p[i]);
        }
    }

    function _sig(Auth.Withdrawal memory w) internal view returns (bytes memory) {
        (uint8 vv, bytes32 r, bytes32 s) = vm.sign(ownerKey, v.withdrawalDigest(w));
        return abi.encodePacked(r, s, vv);
    }

    function deposit(uint256 amt) external {
        amt = bound(amt, 1, 1 ether);
        if (address(v).balance + amt > v.ethCap()) return;
        vm.deal(owner, amt);
        vm.prank(owner);
        v.depositETH{value: amt}();
        deposited += amt;
    }

    function forceSend(uint256 amt) external {
        amt = bound(amt, 1, 0.5 ether);
        vm.deal(address(this), amt);
        new ForceSend{value: amt}(payable(address(v)));
        forced += amt;
    }

    function withdrawNext() external {
        uint256 n = v.nonce();
        if (n >= seq.length) return;
        Auth.Withdrawal memory w = seq[n];
        if (address(v).balance < w.amount) return;
        v.withdraw(w, _sig(w), seqPq[n]);
        withdrawn += w.amount;
        successes++;
    }

    function replayOld(uint256 i) external {
        if (successes == 0) return;
        i = bound(i, 0, successes - 1);
        Auth.Withdrawal memory w = seq[i];
        try v.withdraw(w, _sig(w), seqPq[i]) {
            broken = true;
        } catch {}
    }

    function attackRandom(bytes calldata e, bytes calldata pq, address to, uint256 amt, uint256 nonceSeed) external {
        Auth.Withdrawal memory w = Auth.Withdrawal(address(0), to, bound(amt, 1, 10 ether), nonceSeed % 12, 2_000_000_000);
        try v.withdraw(w, e, pq) {
            broken = true;
        } catch {}
    }

    function attackOwnerEcdsaOnly(address to, uint256 amt) external {
        Auth.Withdrawal memory w = Auth.Withdrawal(address(0), to, bound(amt, 1, 10 ether), v.nonce(), 2_000_000_000);
        bytes memory e = _sig(w);
        try v.withdraw(w, e, new bytes(2420)) {
            broken = true;
        } catch {}
    }
}

contract VaultInvariantTest is VaultBase {
    VaultHandler internal h;

    function setUp() public override {
        super.setUp();
        Auth.Withdrawal[] memory s = new Auth.Withdrawal[](10);
        bytes[] memory p = new bytes[](10);
        for (uint256 n; n < 10; ++n) (s[n], p[n]) = _intent(_seq(n));
        h = new VaultHandler(v0, alice, ALICE_KEY, s, p);
        targetContract(address(h));
    }

    function invariant_accounting_matches_flows() public view {
        assertEq(address(v0).balance, h.deposited() + h.forced() - h.withdrawn());
        assertEq(RECIPIENT.balance, h.withdrawn());
    }

    function invariant_nonce_counts_only_successful_withdrawals() public view {
        assertEq(v0.nonce(), h.successes());
    }

    function invariant_no_unauthorized_or_replayed_withdrawal() public view {
        assertFalse(h.broken());
    }

    function invariant_other_vaults_untouched() public view {
        assertEq(address(v1).balance, 0);
        assertEq(address(v2).balance, 0);
        assertEq(v1.nonce(), 0);
        assertEq(v2.nonce(), 0);
    }

    function afterInvariant() public view {
        // evidence the run exercised real withdrawals, not only skips
        require(h.successes() > 0, "no successful withdrawal in this run");
    }
}
