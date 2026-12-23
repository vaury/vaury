// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import {Test} from "forge-std/Test.sol";
import {Deploy} from "../script/Deploy.s.sol";

contract DeploymentValidationHarness is Deploy {
    function validate(address[] memory creators, address token, bool authorized) external view {
        _validateConfiguration(creators, 0.001 ether, token, 0, false, authorized);
    }
}

/// Exercises the exact pre-broadcast validator without process-global environment mutations.
contract DeploymentSafetyTest is Test {
    DeploymentValidationHarness internal script;
    address[] internal creators;

    function setUp() public {
        script = new DeploymentValidationHarness();
        creators.push(address(0xBEEF));
    }

    function test_mainnet_requires_explicit_authorization_flag() public {
        vm.chainId(4663);
        vm.expectRevert("explicit operator authorization required");
        script.validate(creators, address(0), false);
    }

    function test_first_alpha_rejects_token_even_with_flag() public {
        vm.chainId(4663);
        vm.expectRevert("first alpha is ETH only");
        script.validate(creators, address(0xBEEF), true);
    }

    function test_unsupported_chains_rejected() public {
        vm.chainId(1);
        vm.expectRevert("unsupported deployment chain");
        script.validate(creators, address(0), false);
    }

    function test_zero_creator_rejected() public {
        vm.chainId(31337);
        creators[0] = address(0);
        vm.expectRevert("zero alpha creator");
        script.validate(creators, address(0), false);
    }

    function test_duplicate_creators_rejected() public {
        vm.chainId(31337);
        creators.push(creators[0]);
        vm.expectRevert("duplicate alpha creator");
        script.validate(creators, address(0), false);
    }
}

import {DeployPublic} from "../script/DeployPublic.s.sol";

contract PublicDeploymentHarness is DeployPublic {
    function validate(address v, address r, uint256 cap, bool authorized, bool approved) external view {
        _validate(v, r, cap, authorized, approved);
    }
}

/// Phase 9: the public factory script refuses mainnet without both flags and exact dependency pins.
contract PublicDeploymentSafetyTest is Test {
    PublicDeploymentHarness internal script;
    address internal constant V = 0x24D4bCd682dc47b081Cfe49281B7E6E6b5A53FD7;
    address internal constant R = 0x6985bF95a702CDc20e4D0C56cafA55d6B907D557;

    function setUp() public {
        script = new PublicDeploymentHarness();
        vm.chainId(4663);
    }

    function test_mainnet_requires_operator_and_public_release_flags() public {
        vm.expectRevert("explicit operator authorization required");
        script.validate(V, R, 0.001 ether, false, true);
        vm.expectRevert("independent review and public release approval required");
        script.validate(V, R, 0.001 ether, true, false);
    }

    function test_mainnet_cap_bounds() public {
        vm.expectRevert("initial public cap above 0.001 ETH");
        script.validate(V, R, 0.001 ether + 1, true, true);
        vm.expectRevert("cap required");
        script.validate(V, R, 0, true, true);
    }

    function test_mainnet_dependency_pins() public {
        // right addresses but no/other code here -> codehash pin fails
        vm.expectRevert("verifier pin");
        script.validate(V, R, 0.001 ether, true, true);
        vm.expectRevert("verifier pin");
        script.validate(address(0xBEEF), R, 0.001 ether, true, true);
    }

    function test_unsupported_chain() public {
        vm.chainId(1);
        vm.expectRevert("unsupported deployment chain");
        script.validate(V, R, 0.001 ether, true, true);
    }
}

import {DeployTreasuryPlus} from "../script/DeployTreasuryPlus.s.sol";

contract TreasuryDeploymentHarness is DeployTreasuryPlus {
    function validate(address v, address r, uint256 cap, uint256 tokenCap, bool authorized, bool approved) external view {
        _validate(v, r, cap, tokenCap, authorized, approved);
    }
    function readiness(bool reviewed, bool e2e) external view { _validatePublicReadiness(reviewed, e2e); }
    function publicWaiver(bool reviewed, bool e2e, bool waived, bytes32 hash, bool accepted) external view returns (bool) {
        return _validatePublicReadinessOrWaiver(reviewed, e2e, waived, hash, accepted);
    }
    function publicWaiverScope(address sender, uint64 n, uint256 cap, uint256 tokenCap) external pure {
        _validatePublicWaiverScope(sender, n, cap, tokenCap);
    }
}

/// Phase 2.7A.2: the Treasury+ factory script refuses 4663 without both flags, above the cap, with ERC-20s or
/// without the exact dependency pins (the factory constructor enforces the same on-chain).
contract TreasuryDeploymentSafetyTest is Test {
    TreasuryDeploymentHarness internal script;
    address internal constant V = 0x24D4bCd682dc47b081Cfe49281B7E6E6b5A53FD7;
    address internal constant R = 0x6985bF95a702CDc20e4D0C56cafA55d6B907D557;

    function setUp() public {
        script = new TreasuryDeploymentHarness();
        vm.chainId(4663);
    }

    function test_treasury_mainnet_requires_both_flags() public {
        vm.expectRevert("explicit operator authorization required");
        script.validate(V, R, 0.001 ether, 0, false, true);
        vm.expectRevert("Treasury+ public release approval required");
        script.validate(V, R, 0.001 ether, 0, true, false);
    }

    function test_treasury_mainnet_cap_eth_only_and_pins() public {
        vm.expectRevert("treasury cap above 0.001 ETH");
        script.validate(V, R, 0.001 ether + 1, 0, true, true);
        vm.expectRevert("cap required");
        script.validate(V, R, 0, 0, true, true);
        vm.expectRevert("ETH only on 4663");
        script.validate(V, R, 0.001 ether, 1, true, true);
        vm.expectRevert("verifier pin"); // no code at the pinned address in a local test
        script.validate(V, R, 0.001 ether, 0, true, true);
    }

    function test_treasury_unsupported_chain() public {
        vm.chainId(1);
        vm.expectRevert("unsupported deployment chain");
        script.validate(V, R, 0.001 ether, 0, true, true);
    }
}

import {DeployTreasuryPlusRestricted} from "../script/DeployTreasuryPlusRestricted.s.sol";

contract RestrictedTreasuryDeploymentHarness is DeployTreasuryPlusRestricted {
    function validate(address v, address r, uint256 cap, uint256 tokenCap, bool authorized, bool approved) external view {
        _validate(v, r, cap, tokenCap, authorized, approved);
    }
    function ownerCheck(address owner) external pure { _validateTestOwner(owner); }
    function reviewCheck(bool reviewed) external view { _validateReview(reviewed); }
    function waiverCheck(bool reviewed, bool waived, bytes32 termsHash, address owner) external view returns (bool) {
        return _validateReviewOrWaiver(reviewed, waived, termsHash, owner);
    }
    function senderCheck(address sender, uint64 senderNonce) external pure { _validateWaiverSender(sender, senderNonce); }
}

contract RestrictedTreasuryDeploymentSafetyTest is Test {
    RestrictedTreasuryDeploymentHarness internal script;
    address constant V = 0x24D4bCd682dc47b081Cfe49281B7E6E6b5A53FD7;
    address constant R = 0x6985bF95a702CDc20e4D0C56cafA55d6B907D557;
    function setUp() public { script = new RestrictedTreasuryDeploymentHarness(); vm.chainId(4663); }
    function test_restricted_operator_and_controlled_approval_required() public {
        vm.expectRevert("explicit operator authorization required");
        script.validate(V, R, 0.001 ether, 0, false, true);
        vm.expectRevert("Treasury+ controlled test approval required");
        script.validate(V, R, 0.001 ether, 0, true, false);
    }
    function test_restricted_independent_review_and_owner_required() public {
        vm.expectRevert("independent Treasury+ review required"); script.reviewCheck(false);
        script.reviewCheck(true);
        vm.expectRevert("nonzero test owner required"); script.ownerCheck(address(0));
        script.ownerCheck(address(0xBEEF));
    }
    function test_restricted_cap_token_pins_and_chain() public {
        vm.expectRevert("treasury cap above 0.001 ETH"); script.validate(V, R, 0.001 ether + 1, 0, true, true);
        vm.expectRevert("ETH only on 4663"); script.validate(V, R, 0.001 ether, 1, true, true);
        vm.expectRevert("verifier pin"); script.validate(V, R, 0.001 ether, 0, true, true);
        vm.chainId(1);
        vm.expectRevert("unsupported deployment chain"); script.validate(V, R, 0.001 ether, 0, true, true);
    }
    function test_restricted_waiver_defaults_to_strict_review() public {
        vm.expectRevert("independent Treasury+ review required");
        script.waiverCheck(false, false, bytes32(0), address(0));
        assertFalse(script.waiverCheck(true, false, bytes32(0), address(0)));
    }
    function test_restricted_waiver_binds_exact_terms_and_owner() public {
        bytes32 termsHash = 0x7aec9dda9fa951857652e02b2fb62b2daa88c8a8131fac92b70c731a83abf37c;
        address owner = 0x696D67f237B3E9f42bdE067DEb34273B421ED6E0;
        vm.expectRevert("restricted waiver terms hash"); script.waiverCheck(false, true, bytes32(0), owner);
        vm.expectRevert("restricted waiver owner"); script.waiverCheck(false, true, termsHash, address(0xBEEF));
        assertTrue(script.waiverCheck(false, true, termsHash, owner));
    }
    function test_restricted_waiver_binds_sender_and_nonce() public {
        address sender = 0xe1a3EC69035c907Bf9e06892baf8B8F85Ea9fA1F;
        vm.expectRevert("restricted waiver deployer"); script.senderCheck(address(0xBEEF), 1);
        vm.expectRevert("restricted waiver nonce"); script.senderCheck(sender, 2);
        script.senderCheck(sender, 1);
    }
    function test_public_cannot_use_restricted_waiver() public {
        vm.setEnv("QYRON_TREASURY_RESTRICTED_WAIVER_CONFIRMED", "true");
        TreasuryDeploymentHarness publicScript = new TreasuryDeploymentHarness();
        vm.expectRevert("independent Treasury+ review required"); publicScript.readiness(false, true);
    }
    function test_public_cannot_skip_review_or_controlled_e2e() public {
        TreasuryDeploymentHarness publicScript = new TreasuryDeploymentHarness();
        vm.expectRevert("independent Treasury+ review required"); publicScript.readiness(false, true);
        vm.expectRevert("controlled Treasury+ mainnet E2E required"); publicScript.readiness(true, false);
        publicScript.readiness(true, true);
    }
}


/// Public exception is scoped separately; no restricted waiver or false clean-E2E attestation transfers.
contract PublicTreasuryWaiverSafetyTest is Test {
    TreasuryDeploymentHarness internal script;
    bytes32 constant TERMS = 0x819221a55591b15cabcf1888609d228b0b7c482c123ce99fbcf2fcc8d9e4b1ba;
    address constant DEPLOYER = 0xe1a3EC69035c907Bf9e06892baf8B8F85Ea9fA1F;
    function setUp() public { script = new TreasuryDeploymentHarness(); vm.chainId(4663); }
    function test_public_waiver_defaults_to_strict_review() public {
        vm.expectRevert("independent Treasury+ review required");
        script.publicWaiver(false, true, false, TERMS, true);
        vm.expectRevert("controlled Treasury+ mainnet E2E required");
        script.publicWaiver(true, false, true, TERMS, true);
        assertFalse(script.publicWaiver(true, true, false, bytes32(0), false));
    }
    function test_public_waiver_requires_exact_public_terms() public {
        vm.expectRevert("public waiver terms hash");
        script.publicWaiver(false, false, true, bytes32(0), true);
        vm.expectRevert("public waiver terms hash");
        script.publicWaiver(false, false, true,
            0x7aec9dda9fa951857652e02b2fb62b2daa88c8a8131fac92b70c731a83abf37c, true);
    }
    function test_public_waiver_requires_separate_functional_acceptance() public {
        vm.expectRevert("accepted restricted functional lifecycle required");
        script.publicWaiver(false, true, true, TERMS, false);
        assertTrue(script.publicWaiver(false, false, true, TERMS, true));
    }
    function test_public_waiver_pins_deployer_and_unused_nonce() public {
        vm.expectRevert("public waiver deployer");
        script.publicWaiverScope(address(0xBEEF), 4, 0.001 ether, 0);
        vm.expectRevert("public waiver nonce");
        script.publicWaiverScope(DEPLOYER, 5, 0.001 ether, 0);
        script.publicWaiverScope(DEPLOYER, 4, 0.001 ether, 0);
    }
    function test_public_waiver_exact_caps_no_token_or_cap_variation() public {
        vm.expectRevert("public waiver immutable caps");
        script.publicWaiverScope(DEPLOYER, 4, 0.001 ether - 1, 0);
        vm.expectRevert("public waiver immutable caps");
        script.publicWaiverScope(DEPLOYER, 4, 0.001 ether + 1, 0);
        vm.expectRevert("public waiver immutable caps");
        script.publicWaiverScope(DEPLOYER, 4, 0.001 ether, 1);
    }
}
