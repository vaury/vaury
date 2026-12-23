// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {QuantumVault} from "./QuantumVault.sol";
import {QyronKeyRegistry} from "./QyronKeyRegistry.sol";
import {QyronWithdrawalAuth as Auth} from "./QyronWithdrawalAuth.sol";
import {IMLDSAVerifier} from "./vendor/fireblocks-mldsa/IMLDSAVerifier.sol";

/// @title QuantumVaultPublicFactory — permissionless, ETH-only QuantumVault creation
/// @notice Phase 9 candidate (docs/PUBLIC_VAULT_ARCHITECTURE.md). NOT DEPLOYED; deployment requires an
///         independent security review and explicit operator approval (see script/DeployPublic.s.sol).
///         Differences from the alpha QuantumVaultFactory: no creator allowlist, no ERC-20 support, and
///         the stateless MLDSA44Verifier and permissionless QyronKeyRegistry are injected (reusing the
///         exact-match-verified alpha deployments) instead of being deployed again.
///         Vaults are the unchanged QuantumVault: owner-only deposits, per-vault ETH balance cap, and
///         every withdrawal needs both the owner's ECDSA and the enrolled ML-DSA-44 signature.
///         No owner, no setters, no upgrade, no pause, no fee, no recovery path.
contract QuantumVaultPublicFactory {
    /// keccak256 of helpers/f1600_170.hex — the registry's helper must be the pinned Keccak runtime.
    bytes32 internal constant F1600_CODEHASH = 0x4afb4435879cdf8e50474c7aab2bc3a679caed432550ad6dba64f509309a817b;

    IMLDSAVerifier public immutable verifier;
    QyronKeyRegistry public immutable registry;
    uint256 public immutable ethCap;

    mapping(address => bool) public isVault;
    mapping(address => address[]) private _vaultsOf;

    event VaultCreated(address indexed owner, address indexed vault, bytes32 indexed pkFingerprint, address pkBlob, uint256 index);

    error InvalidDependency();
    error InvalidProofOfPossession();

    /// @dev The verifier's identity cannot be proven from inside the EVM (its helper immutable is private):
    ///      the deployment script pins both runtime code hashes on chain 4663, and both addresses are
    ///      public immutables that anyone (and the frontend manifest check) can compare.
    constructor(IMLDSAVerifier verifier_, QyronKeyRegistry registry_, uint256 ethCap_) {
        if (ethCap_ == 0 || address(verifier_).code.length == 0 || address(registry_).code.length == 0) {
            revert InvalidDependency();
        }
        if (registry_.HELPER().codehash != F1600_CODEHASH) revert InvalidDependency();
        verifier = verifier_;
        registry = registry_;
        ethCap = ethCap_;
    }

    /// @param pk     the 1,312-byte ML-DSA-44 public key (blob derived and deployed on-chain by the registry)
    /// @param popSig ML-DSA-44 signature over registrationMessage(msg.sender, keccak256(pk), index).
    ///               Binds chain, THIS factory, owner and index, so alpha-factory or other-owner PoPs fail.
    function createVault(bytes calldata pk, bytes calldata popSig) external returns (QuantumVault vault) {
        address blob = registry.register(pk);
        bytes32 fp = keccak256(pk);
        uint256 index = _vaultsOf[msg.sender].length;
        if (!_verify(blob, registrationMessage(msg.sender, fp, index), popSig)) revert InvalidProofOfPossession();
        vault = new QuantumVault(msg.sender, verifier, blob, fp, ethCap, address(0), 0);
        isVault[address(vault)] = true;
        _vaultsOf[msg.sender].push(address(vault));
        emit VaultCreated(msg.sender, address(vault), fp, blob, index);
    }

    function registrationMessage(address owner, bytes32 pkFingerprint, uint256 index) public view returns (bytes memory) {
        return Auth.registrationMessage(block.chainid, address(this), owner, pkFingerprint, index);
    }

    function vaultsOf(address owner) external view returns (address[] memory) {
        return _vaultsOf[owner];
    }

    function vaultCount(address owner) external view returns (uint256) {
        return _vaultsOf[owner].length;
    }

    function _verify(address blob, bytes memory message, bytes calldata sig) private view returns (bool) {
        try verifier.verify(blob, message, sig) returns (bool ok) {
            return ok;
        } catch {
            return false;
        }
    }
}
