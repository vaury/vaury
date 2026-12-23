// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {QuantumVault} from "./QuantumVault.sol";
import {QyronKeyRegistry} from "./QyronKeyRegistry.sol";
import {QyronWithdrawalAuth as Auth} from "./QyronWithdrawalAuth.sol";
import {IMLDSAVerifier} from "./vendor/fireblocks-mldsa/IMLDSAVerifier.sol";
import {MLDSA44Verifier} from "./vendor/fireblocks-mldsa/MLDSA44Verifier.sol";

/// @title QuantumVaultFactory — creates QuantumVaults bound to on-chain-derived ML-DSA-44 keys
/// @notice Deploys its own MLDSA44Verifier and QyronKeyRegistry in the constructor, so neither can be
///         substituted. No owner and no setters: the alpha creator allowlist, caps and supported
///         token are fixed at deployment. Opening to the public means deploying a new factory after
///         an independent audit — there is no switch to flip.
contract QuantumVaultFactory {
    IMLDSAVerifier public immutable verifier;
    QyronKeyRegistry public immutable registry;
    uint256 public immutable ethCap;
    address public immutable token;
    uint256 public immutable tokenCap;

    mapping(address => bool) public isAlphaCreator;
    mapping(address => bool) public isVault;
    mapping(address => address[]) private _vaultsOf;

    event VaultCreated(address indexed owner, address indexed vault, bytes32 indexed pkFingerprint, address pkBlob, uint256 index);

    error NotAlphaCreator();
    error InvalidProofOfPossession();

    constructor(address f1600Helper, address[] memory alphaCreators, uint256 ethCap_, address token_, uint256 tokenCap_) {
        verifier = IMLDSAVerifier(address(new MLDSA44Verifier(f1600Helper)));
        registry = new QyronKeyRegistry(f1600Helper);
        for (uint256 i; i < alphaCreators.length; ++i) {
            isAlphaCreator[alphaCreators[i]] = true;
        }
        ethCap = ethCap_;
        token = token_;
        tokenCap = tokenCap_;
    }

    /// @param pk     the 1,312-byte ML-DSA-44 public key (blob derived and deployed on-chain)
    /// @param popSig ML-DSA-44 signature over registrationMessage(msg.sender, keccak256(pk), index)
    function createVault(bytes calldata pk, bytes calldata popSig) external returns (QuantumVault vault) {
        if (!isAlphaCreator[msg.sender]) revert NotAlphaCreator();
        address blob = registry.register(pk);
        bytes32 fp = keccak256(pk);
        uint256 index = _vaultsOf[msg.sender].length;
        if (!_verify(blob, registrationMessage(msg.sender, fp, index), popSig)) revert InvalidProofOfPossession();
        vault = new QuantumVault(msg.sender, verifier, blob, fp, ethCap, token, tokenCap);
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
