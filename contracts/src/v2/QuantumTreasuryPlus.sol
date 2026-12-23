// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {QyronTreasuryAuth as Auth} from "./QyronTreasuryAuth.sol";
import {IMLDSAVerifier} from "../vendor/fireblocks-mldsa/IMLDSAVerifier.sol";

interface IERC20Balance {
    function balanceOf(address) external view returns (uint256);
}

/// @title QuantumTreasuryPlus — QYRON V2 treasury with bounded, revocable AI-agent allowances
/// @notice EXPERIMENTAL, UNAUDITED. Created only by QuantumTreasuryPlusFactory (local 31337, or Robinhood Chain 4663
///         with pinned dependencies, ETH only and a capped balance).
///         A separate, versioned contract; V1 QuantumVault is unchanged and not upgradeable.
///         Authority model (docs/V2_ARCHITECTURE.md §6):
///         - Dual signature (owner ECDSA + ML-DSA-44): withdraw, setAllowance (create/modify), setGuardian,
///           addAsset, unfreeze. Each is bound to chain, treasury, operation, parameters, nonce and deadline.
///         - Owner transaction only (msg.sender == owner, ECDSA by transaction): revokeAllowance, freeze, deposits.
///           Revoke and freeze can only reduce authority.
///         - Guardian transaction: freeze only.
///         - Agent transaction (msg.sender == agent, ECDSA only; decision D-1, production acceptance PENDING):
///           agentSpend, bounded by the dual-signed allowance.
///         No admin, upgrade, delegatecall, selfdestruct, approvals, arbitrary calls or recovery path.
contract QuantumTreasuryPlus {
    uint256 private constant SECP256K1_N_HALF = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;
    uint256 public constant MAX_RECIPIENTS = 8;
    uint256 public constant MAX_PERIOD = 365 days;
    uint256 public constant MAX_ALLOWANCE_DURATION = 365 days; // no unlimited validity; renewal needs both signatures

    address public immutable owner;
    IMLDSAVerifier public immutable verifier;
    address public immutable pkBlob;
    bytes32 public immutable pkBlobCodeHash;
    bytes32 public immutable pkFingerprint;
    address public immutable factory;
    uint256 public immutable ethCap;
    uint256 public immutable maxTokenCap;

    struct Allowance {
        address agent;
        address asset;
        bool revoked;
        uint256 maxPerTx;
        uint256 periodCap;
        uint256 periodSeconds;
        uint256 totalCap;
        uint256 expiry;
        uint256 periodStart;
        uint256 spentInPeriod;
        uint256 spentTotal;
        address[] recipients;
    }

    /// Next valid owner nonce, shared by every dual-signed operation.
    uint256 public nonce;
    address public guardian;
    bool public frozen;
    /// Increments on every unfrozen -> frozen transition.
    uint256 public freezeEpoch;
    uint256 public allowanceCount;
    /// Deposit-time balance cap per approved ERC-20; zero = not approved.
    mapping(address => uint256) public tokenCap;
    mapping(uint256 => Allowance) private _allowances;
    uint256 private _locked = 1;

    event Deposited(address indexed asset, address indexed from, uint256 amount);
    event Withdrawn(address indexed asset, address indexed recipient, uint256 amount, uint256 indexed nonce);
    event AllowanceSet(
        uint256 indexed allowanceId,
        address indexed agent,
        address indexed asset,
        bool created,
        uint256 maxPerTx,
        uint256 periodCap,
        uint256 periodSeconds,
        uint256 totalCap,
        uint256 expiry,
        address[] recipients,
        uint256 nonce
    );
    event AllowanceRevoked(uint256 indexed allowanceId, address indexed agent);
    event AgentSpent(
        uint256 indexed allowanceId,
        address indexed agent,
        address indexed recipient,
        address asset,
        uint256 amount,
        uint256 spentInPeriod,
        uint256 spentTotal
    );
    event Frozen(address indexed by, uint256 indexed freezeEpoch);
    event Unfrozen(uint256 indexed freezeEpoch, uint256 nonce);
    event GuardianSet(address indexed guardian, uint256 nonce);
    event AssetAdded(address indexed token, uint256 cap, uint256 nonce);

    error NotOwner();
    error NotAuthorized();
    error NotAgent();
    error ZeroAmount();
    error CapExceeded();
    error UnsupportedAsset();
    error UnsupportedTokenBehavior();
    error DirectTransferRejected();
    error Reentrancy();
    error Expired();
    error BadNonce();
    error BadRecipient();
    error InsufficientBalance();
    error InvalidClassicalSignature();
    error KeyDataMismatch();
    error InvalidPostQuantumSignature();
    error TransferFailed();
    error InvalidAllowance();
    error UnknownAllowance();
    error AllowanceRevokedError();
    error AllowanceExpired();
    error TreasuryFrozen();
    error NotFrozen();
    error BadFreezeEpoch();
    error PerTxCapExceeded();
    error PeriodCapExceeded();
    error TotalCapExceeded();
    error InvalidGuardian();
    error InvalidAsset();

    constructor(
        address owner_,
        IMLDSAVerifier verifier_,
        address pkBlob_,
        bytes32 pkFingerprint_,
        uint256 ethCap_,
        uint256 maxTokenCap_
    ) {
        owner = owner_;
        verifier = verifier_;
        pkBlob = pkBlob_;
        pkBlobCodeHash = pkBlob_.codehash;
        pkFingerprint = pkFingerprint_;
        factory = msg.sender;
        ethCap = ethCap_;
        maxTokenCap = maxTokenCap_;
    }

    modifier nonReentrant() {
        if (_locked != 1) revert Reentrancy();
        _locked = 2;
        _;
        _locked = 1;
    }

    modifier onlyOwnerTx() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    receive() external payable {
        revert DirectTransferRejected();
    }

    // ---------------------------------------------------------------- deposits (owner only, capped)

    function depositETH() external payable nonReentrant onlyOwnerTx {
        if (msg.value == 0) revert ZeroAmount();
        if (address(this).balance > ethCap) revert CapExceeded();
        emit Deposited(address(0), msg.sender, msg.value);
    }

    function depositToken(address token, uint256 amount) external nonReentrant onlyOwnerTx {
        uint256 cap = tokenCap[token];
        if (cap == 0) revert UnsupportedAsset();
        if (amount == 0) revert ZeroAmount();
        uint256 before = _balanceOf(token, address(this));
        _call(token, abi.encodeWithSelector(0x23b872dd, msg.sender, address(this), amount)); // transferFrom
        uint256 afterBal = _balanceOf(token, address(this));
        if (afterBal < before || afterBal - before != amount) revert UnsupportedTokenBehavior();
        if (afterBal > cap) revert CapExceeded();
        emit Deposited(token, msg.sender, amount);
    }

    // ---------------------------------------------------------------- dual-signed owner operations

    /// Allowed while frozen: a freeze restrains agents, never the owner's dual-signed exit.
    function withdraw(Auth.Withdraw calldata w, bytes calldata ecdsaSig, bytes calldata pqSig) external nonReentrant {
        if (w.amount == 0) revert ZeroAmount();
        if (w.recipient == address(0) || w.recipient == address(this)) revert BadRecipient();
        if (!_supported(w.asset)) revert UnsupportedAsset();
        if (balanceOf(w.asset) < w.amount) revert InsufficientBalance();
        _authorize(Auth.OP_WITHDRAW, Auth.hash(w), w.nonce, w.deadline, ecdsaSig, pqSig);
        _transferOut(w.asset, w.recipient, w.amount);
        emit Withdrawn(w.asset, w.recipient, w.amount, w.nonce);
    }

    /// Creates (allowanceId == allowanceCount) or modifies an existing, unrevoked allowance.
    /// Modification keeps agent, asset, spentTotal and the current period's accounting.
    /// Revocation is permanent, so a stale signed modification cannot revive a revoked allowance.
    function setAllowance(Auth.SetAllowance calldata a, bytes calldata ecdsaSig, bytes calldata pqSig)
        external
        nonReentrant
    {
        _validateAllowance(a);
        bool created = a.allowanceId == allowanceCount;
        if (!created) {
            if (a.allowanceId > allowanceCount) revert UnknownAllowance();
            Allowance storage cur = _allowances[a.allowanceId];
            if (cur.revoked) revert AllowanceRevokedError();
            if (cur.agent != a.agent || cur.asset != a.asset) revert InvalidAllowance();
        }
        _authorize(Auth.OP_SET_ALLOWANCE, Auth.hash(a), a.nonce, a.deadline, ecdsaSig, pqSig);

        Allowance storage s = _allowances[a.allowanceId];
        if (created) {
            allowanceCount = a.allowanceId + 1;
            s.agent = a.agent;
            s.asset = a.asset;
            s.periodStart = block.timestamp;
        }
        s.maxPerTx = a.maxPerTx;
        s.periodCap = a.periodCap;
        s.periodSeconds = a.periodSeconds;
        s.totalCap = a.totalCap;
        s.expiry = a.expiry;
        s.recipients = a.recipients;
        emit AllowanceSet(
            a.allowanceId,
            a.agent,
            a.asset,
            created,
            a.maxPerTx,
            a.periodCap,
            a.periodSeconds,
            a.totalCap,
            a.expiry,
            a.recipients,
            a.nonce
        );
    }

    function setGuardian(Auth.SetGuardian calldata g, bytes calldata ecdsaSig, bytes calldata pqSig) external nonReentrant {
        if (g.guardian == address(this) || g.guardian == owner) revert InvalidGuardian();
        _authorize(Auth.OP_SET_GUARDIAN, Auth.hash(g), g.nonce, g.deadline, ecdsaSig, pqSig);
        guardian = g.guardian;
        emit GuardianSet(g.guardian, g.nonce);
    }

    /// Approves one ERC-20. Approval is permanent; its deposit cap is bounded by the factory's maxTokenCap.
    function addAsset(Auth.AddAsset calldata t, bytes calldata ecdsaSig, bytes calldata pqSig) external nonReentrant {
        if (t.token == address(0) || t.token == address(this) || t.token.code.length == 0) revert InvalidAsset();
        if (tokenCap[t.token] != 0) revert InvalidAsset();
        if (t.cap == 0 || t.cap > maxTokenCap) revert CapExceeded();
        _authorize(Auth.OP_ADD_ASSET, Auth.hash(t), t.nonce, t.deadline, ecdsaSig, pqSig);
        tokenCap[t.token] = t.cap;
        emit AssetAdded(t.token, t.cap, t.nonce);
    }

    function unfreeze(Auth.Unfreeze calldata u, bytes calldata ecdsaSig, bytes calldata pqSig) external nonReentrant {
        if (!frozen) revert NotFrozen();
        if (u.freezeEpoch != freezeEpoch) revert BadFreezeEpoch();
        _authorize(Auth.OP_UNFREEZE, Auth.hash(u), u.nonce, u.deadline, ecdsaSig, pqSig);
        frozen = false;
        emit Unfrozen(u.freezeEpoch, u.nonce);
    }

    // ---------------------------------------------------------------- restrictive operations (single signature)

    /// Permanent. Owner transaction only.
    function revokeAllowance(uint256 allowanceId) external onlyOwnerTx {
        if (allowanceId >= allowanceCount) revert UnknownAllowance();
        Allowance storage s = _allowances[allowanceId];
        s.revoked = true;
        emit AllowanceRevoked(allowanceId, s.agent);
    }

    /// Owner or guardian. Blocks every agent spend; does not block the owner's dual-signed operations.
    /// Freezing an already frozen treasury is a no-op, so a guardian cannot churn the epoch.
    function freeze() external {
        if (msg.sender != owner && (msg.sender != guardian || guardian == address(0))) revert NotAuthorized();
        if (frozen) return;
        frozen = true;
        uint256 epoch = ++freezeEpoch;
        emit Frozen(msg.sender, epoch);
    }

    // ---------------------------------------------------------------- agent spend (ECDSA only, bounded)

    function agentSpend(uint256 allowanceId, address recipient, uint256 amount) external nonReentrant {
        if (allowanceId >= allowanceCount) revert UnknownAllowance();
        Allowance storage s = _allowances[allowanceId];
        if (msg.sender != s.agent) revert NotAgent();
        if (frozen) revert TreasuryFrozen();
        if (s.revoked) revert AllowanceRevokedError();
        if (block.timestamp > s.expiry) revert AllowanceExpired();
        if (amount == 0) revert ZeroAmount();
        if (amount > s.maxPerTx) revert PerTxCapExceeded();
        if (!_isRecipient(s.recipients, recipient)) revert BadRecipient();

        uint256 inPeriod = s.spentInPeriod;
        if (block.timestamp >= s.periodStart + s.periodSeconds) {
            s.periodStart = block.timestamp; // rollover resets the period budget only, never spentTotal
            inPeriod = 0;
        }
        if (inPeriod + amount > s.periodCap) revert PeriodCapExceeded();
        uint256 total = s.spentTotal + amount;
        if (total > s.totalCap) revert TotalCapExceeded();
        address asset = s.asset;
        if (balanceOf(asset) < amount) revert InsufficientBalance();

        s.spentInPeriod = inPeriod + amount; // effects before interactions
        s.spentTotal = total;
        _transferOut(asset, recipient, amount);
        emit AgentSpent(allowanceId, msg.sender, recipient, asset, amount, inPeriod + amount, total);
    }

    // ---------------------------------------------------------------- views

    function balanceOf(address asset) public view returns (uint256) {
        if (asset == address(0)) return address(this).balance;
        if (tokenCap[asset] == 0) return 0;
        return _balanceOf(asset, address(this));
    }

    function getAllowance(uint256 allowanceId) external view returns (Allowance memory) {
        if (allowanceId >= allowanceCount) revert UnknownAllowance();
        return _allowances[allowanceId];
    }

    /// The largest amount agentSpend would currently accept (0 when frozen, revoked, expired or exhausted).
    /// It ignores the recipient, and ignores the treasury balance only when it exceeds the budget.
    function spendable(uint256 allowanceId) external view returns (uint256 amount) {
        if (allowanceId >= allowanceCount || frozen) return 0;
        Allowance storage s = _allowances[allowanceId];
        if (s.revoked || block.timestamp > s.expiry) return 0;
        uint256 inPeriod = block.timestamp >= s.periodStart + s.periodSeconds ? 0 : s.spentInPeriod;
        amount = s.maxPerTx;
        amount = _min(amount, s.periodCap > inPeriod ? s.periodCap - inPeriod : 0);
        amount = _min(amount, s.totalCap > s.spentTotal ? s.totalCap - s.spentTotal : 0);
        amount = _min(amount, balanceOf(s.asset));
    }

    /// EIP-712 digest the owner's wallet signs for an operation with `structHash` (Auth.hash of the struct).
    function authDigest(bytes32 structHash) external view returns (bytes32) {
        return Auth.digest(structHash, block.chainid, address(this));
    }

    /// Exact 192-byte message the ML-DSA-44 key signs for operation `op` with `structHash`.
    function authPqMessage(uint8 op, bytes32 structHash) external view returns (bytes memory) {
        return Auth.pqMessage(op, structHash, block.chainid, address(this));
    }

    // ---------------------------------------------------------------- internals

    function _authorize(
        uint8 op,
        bytes32 structHash,
        uint256 n,
        uint256 deadline,
        bytes calldata ecdsaSig,
        bytes calldata pqSig
    ) private {
        if (block.timestamp > deadline) revert Expired();
        if (n != nonce) revert BadNonce();
        if (_recover(Auth.digest(structHash, block.chainid, address(this)), ecdsaSig) != owner) {
            revert InvalidClassicalSignature();
        }
        if (pkBlob.codehash != pkBlobCodeHash) revert KeyDataMismatch();
        if (!_pqValid(Auth.pqMessage(op, structHash, block.chainid, address(this)), pqSig)) {
            revert InvalidPostQuantumSignature();
        }
        nonce = n + 1;
    }

    function _validateAllowance(Auth.SetAllowance calldata a) private view {
        if (a.agent == address(0) || a.agent == owner || a.agent == address(this)) revert InvalidAllowance();
        if (!_supported(a.asset)) revert UnsupportedAsset();
        if (a.maxPerTx == 0 || a.maxPerTx > a.periodCap || a.periodCap > a.totalCap) revert InvalidAllowance();
        if (a.periodSeconds == 0 || a.periodSeconds > MAX_PERIOD) revert InvalidAllowance();
        if (a.expiry <= block.timestamp || a.expiry > block.timestamp + MAX_ALLOWANCE_DURATION) revert InvalidAllowance();
        uint256 n = a.recipients.length;
        if (n == 0 || n > MAX_RECIPIENTS) revert InvalidAllowance();
        address prev = address(0);
        for (uint256 i; i < n; ++i) {
            address r = a.recipients[i];
            if (r <= prev || r == address(this)) revert InvalidAllowance(); // sorted, unique, nonzero
            prev = r;
        }
    }

    function _supported(address asset) private view returns (bool) {
        return asset == address(0) || tokenCap[asset] != 0;
    }

    function _isRecipient(address[] storage list, address r) private view returns (bool) {
        uint256 n = list.length;
        for (uint256 i; i < n; ++i) {
            if (list[i] == r) return true;
        }
        return false;
    }

    function _transferOut(address asset, address to, uint256 amount) private {
        if (asset == address(0)) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else {
            uint256 selfBefore = _balanceOf(asset, address(this));
            uint256 toBefore = _balanceOf(asset, to);
            _call(asset, abi.encodeWithSelector(0xa9059cbb, to, amount)); // transfer
            if (_balanceOf(asset, address(this)) != selfBefore - amount || _balanceOf(asset, to) != toBefore + amount) {
                revert UnsupportedTokenBehavior();
            }
        }
    }

    function _pqValid(bytes memory message, bytes calldata sig) private view returns (bool) {
        try verifier.verify(pkBlob, message, sig) returns (bool ok) {
            return ok;
        } catch {
            return false;
        }
    }

    /// ECDSA recover with EIP-2 low-s and v ∈ {27, 28}; returns address(0) on any malformed input.
    function _recover(bytes32 digest, bytes calldata sig) private pure returns (address) {
        if (sig.length != 65) return address(0);
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        uint8 v = uint8(sig[64]);
        if (uint256(s) > SECP256K1_N_HALF || (v != 27 && v != 28)) return address(0);
        return ecrecover(digest, v, r, s);
    }

    function _balanceOf(address t, address who) private view returns (uint256) {
        return IERC20Balance(t).balanceOf(who);
    }

    /// Token call accepting "returns true" and "returns nothing" ERC-20s; false, revert or no code fails.
    function _call(address t, bytes memory data) private {
        if (t.code.length == 0) revert UnsupportedTokenBehavior();
        (bool ok, bytes memory ret) = t.call(data);
        if (!ok || (ret.length != 0 && (ret.length != 32 || abi.decode(ret, (uint256)) != 1))) {
            revert UnsupportedTokenBehavior();
        }
    }

    function _min(uint256 a, uint256 b) private pure returns (uint256) {
        return a < b ? a : b;
    }
}
