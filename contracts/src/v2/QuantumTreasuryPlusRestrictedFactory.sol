// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {QuantumTreasuryPlusFactory} from "./QuantumTreasuryPlusFactory.sol";
import {QuantumTreasuryPlus} from "./QuantumTreasuryPlus.sol";
import {QyronKeyRegistry} from "../QyronKeyRegistry.sol";
import {IMLDSAVerifier} from "../vendor/fireblocks-mldsa/IMLDSAVerifier.sol";

/// @notice Developer-only creation. No opening switch, admin, forwarder or recovery authority.
///         The fixed cap applies to normal deposits, not forced ETH or cumulative spending.
contract QuantumTreasuryPlusRestrictedFactory is QuantumTreasuryPlusFactory {
    address public immutable testOwner;

    error InvalidTestOwner();
    error NotTestOwner();

    constructor(IMLDSAVerifier verifier_, QyronKeyRegistry registry_, address testOwner_)
        QuantumTreasuryPlusFactory(verifier_, registry_, 0.001 ether, 0)
    {
        if (testOwner_ == address(0) || testOwner_ == address(this)) revert InvalidTestOwner();
        testOwner = testOwner_;
    }

    function createTreasury(bytes calldata pk, bytes calldata popSig)
        public override returns (QuantumTreasuryPlus t)
    {
        // Checked before registration, verification, or any state mutation. super preserves msg.sender.
        if (msg.sender != testOwner) revert NotTestOwner();
        return super.createTreasury(pk, popSig);
    }
}
