// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title FirewallProxy
/// @notice EIP-1967 proxy that delegatecalls an implementation and enforces
///         firewall rules before and after each forwarded call.
/// @dev The proxy starts with zero rules. Only the admin enables rules and
///      sets their parameters. View calls that fail the mutability probe are
///      forwarded through a self STATICCALL so a failed probe cannot skip the
///      rules on a mutable path. On that view path `msg.sender` inside the
///      implementation is this proxy, not the original caller.
contract FirewallProxy {
    error FirewallBlocked(uint8 ruleType);
    error NotAdmin();
    error NotSelf();
    error InvalidImplementation();
    error InvalidAdmin();
    error UnsupportedRule(uint8 ruleType);
    error MutableStaticDelegate();
    error InvalidWindow();
    error EmptyAllowed();

    event RuleEnabledUpdated(uint8 indexed ruleType, bool enabled);
    event ImplementationUpgraded(address indexed implementation);
    event MaxOutflowPerTxUpdated(uint256 maxWei);
    event MaxOutflowPerWindowUpdated(uint256 maxWei, uint256 windowSeconds);
    event RestrictedFunctionUpdated(bytes4 indexed selector, address[] allowed);

    /// @dev Indexes match RULE_TYPES in shared/src/rule.ts.
    uint8 internal constant RULE_NO_REENTRANCY = 0;
    uint8 internal constant RULE_MAX_OUTFLOW_PER_TX = 1;
    uint8 internal constant RULE_MAX_OUTFLOW_PER_WINDOW = 2;
    uint8 internal constant RULE_CALLER_OUTFLOW_LIMIT = 3;
    uint8 internal constant RULE_RESTRICTED_FUNCTION = 4;

    /// @dev bytes32(uint256(keccak256("eip1967.proxy.implementation")) - 1)
    bytes32 public constant firewallImplementationSlot =
        0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc;

    /// @dev bytes32(uint256(keccak256("eip1967.proxy.admin")) - 1)
    bytes32 public constant firewallAdminSlot =
        0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103;

    /// @dev ERC-7201 slot for namespace "firewall.FirewallProxy".
    bytes32 public constant firewallStorageSlot =
        0x52ebb68a52bd0ff45d07efe17e4b1d292d6f930aaf0614fdbeabe72b04a93e00;

    struct FirewallStorage {
        bool entered;
        uint256 lastBalanceBefore;
        mapping(uint8 => bool) ruleEnabled;
        uint256 maxOutflowPerTx;
        uint256 maxOutflowPerWindow;
        uint256 windowSeconds;
        uint256 windowStartedAt;
        uint256 windowOutflow;
        mapping(address => uint256) callerDeposited;
        mapping(address => uint256) callerWithdrawn;
        bytes4 restrictedSelector;
        address[] restrictedAllowedList;
        mapping(address => bool) restrictedAllowed;
    }

    constructor(address implementation, address admin, bytes memory initData) {
        if (implementation.code.length == 0) revert InvalidImplementation();
        if (admin == address(0)) revert InvalidAdmin();
        _setImplementation(implementation);
        _setAdmin(admin);

        // Empty initData means the protected contract needs no initialize() call.
        if (initData.length != 0) {
            (bool success, bytes memory returndata) = implementation.delegatecall(initData);
            if (!success) {
                _revertWithData(returndata);
            }
        }
    }

    function firewallRuleNoReentrancy() external pure returns (uint8) {
        return RULE_NO_REENTRANCY;
    }

    function firewallRuleMaxOutflowPerTx() external pure returns (uint8) {
        return RULE_MAX_OUTFLOW_PER_TX;
    }

    function firewallRuleMaxOutflowPerWindow() external pure returns (uint8) {
        return RULE_MAX_OUTFLOW_PER_WINDOW;
    }

    function firewallRuleCallerOutflowLimit() external pure returns (uint8) {
        return RULE_CALLER_OUTFLOW_LIMIT;
    }

    function firewallRuleRestrictedFunction() external pure returns (uint8) {
        return RULE_RESTRICTED_FUNCTION;
    }

    function firewallImplementation() external view returns (address) {
        return _implementation();
    }

    function firewallAdmin() external view returns (address) {
        return _admin();
    }

    function firewallIsRuleEnabled(uint8 ruleType) external view returns (bool) {
        return _firewallStorage().ruleEnabled[ruleType];
    }

    function firewallLastBalanceBefore() external view returns (uint256) {
        return _firewallStorage().lastBalanceBefore;
    }

    function firewallMaxOutflowPerTx() external view returns (uint256) {
        return _firewallStorage().maxOutflowPerTx;
    }

    function firewallMaxOutflowPerWindow() external view returns (uint256) {
        return _firewallStorage().maxOutflowPerWindow;
    }

    function firewallWindowSeconds() external view returns (uint256) {
        return _firewallStorage().windowSeconds;
    }

    function firewallRestrictedSelector() external view returns (bytes4) {
        return _firewallStorage().restrictedSelector;
    }

    function firewallIsRestrictedAllowed(address account) external view returns (bool) {
        return _firewallStorage().restrictedAllowed[account];
    }

    function firewallCallerDeposited(address account) external view returns (uint256) {
        return _firewallStorage().callerDeposited[account];
    }

    function firewallSetRuleEnabled(uint8 ruleType, bool enabled) external {
        if (msg.sender != _admin()) revert NotAdmin();
        if (ruleType > RULE_RESTRICTED_FUNCTION) revert UnsupportedRule(ruleType);
        _firewallStorage().ruleEnabled[ruleType] = enabled;
        emit RuleEnabledUpdated(ruleType, enabled);
    }

    function firewallSetMaxOutflowPerTx(uint256 maxWei) external {
        if (msg.sender != _admin()) revert NotAdmin();
        _firewallStorage().maxOutflowPerTx = maxWei;
        emit MaxOutflowPerTxUpdated(maxWei);
    }

    function firewallSetMaxOutflowPerWindow(uint256 maxWei, uint256 windowSeconds) external {
        if (msg.sender != _admin()) revert NotAdmin();
        if (windowSeconds == 0) revert InvalidWindow();
        FirewallStorage storage $ = _firewallStorage();
        $.maxOutflowPerWindow = maxWei;
        $.windowSeconds = windowSeconds;
        emit MaxOutflowPerWindowUpdated(maxWei, windowSeconds);
    }

    function firewallSetRestrictedFunction(bytes4 selector, address[] calldata allowed) external {
        if (msg.sender != _admin()) revert NotAdmin();
        if (allowed.length == 0) revert EmptyAllowed();

        FirewallStorage storage $ = _firewallStorage();
        address[] storage previous = $.restrictedAllowedList;
        uint256 previousLength = previous.length;
        for (uint256 i = 0; i < previousLength; ++i) {
            $.restrictedAllowed[previous[i]] = false;
        }
        delete $.restrictedAllowedList;

        $.restrictedSelector = selector;
        uint256 allowedLength = allowed.length;
        for (uint256 i = 0; i < allowedLength; ++i) {
            address account = allowed[i];
            $.restrictedAllowed[account] = true;
            $.restrictedAllowedList.push(account);
        }
        emit RestrictedFunctionUpdated(selector, allowed);
    }

    function firewallUpgradeTo(address newImplementation) external {
        if (msg.sender != _admin()) revert NotAdmin();
        if (newImplementation.code.length == 0) revert InvalidImplementation();
        _setImplementation(newImplementation);
        emit ImplementationUpgraded(newImplementation);
    }

    /// @dev Self-call used only to detect a mutable context. The probe writes
    ///      storage, so it fails under STATICCALL.
    function firewallProbeMutable() external {
        if (msg.sender != address(this)) revert NotSelf();
        FirewallStorage storage $ = _firewallStorage();
        $.lastBalanceBefore = $.lastBalanceBefore;
    }

    /// @dev Internal-only view entry. Callers must reach it with STATICCALL.
    ///      `msg.sender` here is this proxy, not the original account.
    ///      A mutable self-call would skip the rule checks, so this reverts
    ///      unless the current context is STATICCALL.
    function firewallStaticDelegate(bytes calldata data) external returns (bytes memory returndata) {
        if (msg.sender != address(this)) revert NotSelf();
        if (_probeMutable()) revert MutableStaticDelegate();
        address impl = _implementation();
        bool success;
        (success, returndata) = impl.delegatecall(data);
        if (!success) {
            _revertWithData(returndata);
        }
    }

    receive() external payable {
        _fallback();
    }

    fallback() external payable {
        _fallback();
    }

    function _fallback() private {
        // Fail closed: a failed probe never takes the mutable delegatecall path.
        if (!_probeMutable()) {
            _staticDelegateAndReturn();
        }

        // ETH for this call is already credited, so subtract msg.value.
        uint256 balanceBefore = address(this).balance - msg.value;
        FirewallStorage storage $ = _firewallStorage();
        $.lastBalanceBefore = balanceBefore;

        _checkRulesBefore($);

        (bool success, bytes memory returndata) = _implementation().delegatecall(msg.data);
        if (!success) {
            _revertWithData(returndata);
        }

        _checkRulesAfter($, balanceBefore);
        _returnWithData(returndata);
    }

    function _checkRulesBefore(FirewallStorage storage $) private {
        // Record deposits even while CALLER_OUTFLOW_LIMIT is off, so honest
        // users are not blocked when the admin enables the rule later.
        $.callerDeposited[msg.sender] += msg.value;

        if ($.ruleEnabled[RULE_RESTRICTED_FUNCTION] && msg.data.length >= 4) {
            bytes4 selector = bytes4(msg.data[:4]);
            if (selector == $.restrictedSelector && !$.restrictedAllowed[msg.sender]) {
                revert FirewallBlocked(RULE_RESTRICTED_FUNCTION);
            }
        }

        if (!$.ruleEnabled[RULE_NO_REENTRANCY]) return;
        if ($.entered) revert FirewallBlocked(RULE_NO_REENTRANCY);
        $.entered = true;
    }

    function _checkRulesAfter(FirewallStorage storage $, uint256 balanceBefore) private {
        $.lastBalanceBefore = balanceBefore;

        uint256 outflow = _outflow(balanceBefore);
        // Attribute outflow even while CALLER_OUTFLOW_LIMIT is off so a later
        // enable sees the same lifetime totals as the deposits recorded above.
        $.callerWithdrawn[msg.sender] += outflow;

        if ($.ruleEnabled[RULE_MAX_OUTFLOW_PER_TX] && outflow > $.maxOutflowPerTx) {
            revert FirewallBlocked(RULE_MAX_OUTFLOW_PER_TX);
        }

        if ($.ruleEnabled[RULE_MAX_OUTFLOW_PER_WINDOW]) {
            _accrueWindow($, outflow);
            if ($.windowOutflow > $.maxOutflowPerWindow) {
                revert FirewallBlocked(RULE_MAX_OUTFLOW_PER_WINDOW);
            }
        }

        if (
            $.ruleEnabled[RULE_CALLER_OUTFLOW_LIMIT]
                && $.callerWithdrawn[msg.sender] > $.callerDeposited[msg.sender]
        ) {
            revert FirewallBlocked(RULE_CALLER_OUTFLOW_LIMIT);
        }

        if (!$.ruleEnabled[RULE_NO_REENTRANCY]) return;
        $.entered = false;
    }

    /// @dev Outflow = balanceBefore + msg.value - balanceAfter, never below zero.
    function _outflow(uint256 balanceBefore) private view returns (uint256) {
        uint256 credited = balanceBefore + msg.value;
        uint256 balanceAfter = address(this).balance;
        if (balanceAfter >= credited) return 0;
        return credited - balanceAfter;
    }

    function _accrueWindow(FirewallStorage storage $, uint256 outflow) private {
        uint256 windowSeconds = $.windowSeconds;
        if (windowSeconds == 0 || block.timestamp >= $.windowStartedAt + windowSeconds) {
            $.windowStartedAt = block.timestamp;
            $.windowOutflow = 0;
        }
        $.windowOutflow += outflow;
    }

    function _staticDelegateAndReturn() private view {
        (bool success, bytes memory returndata) = address(this).staticcall(
            abi.encodeCall(this.firewallStaticDelegate, (msg.data))
        );
        if (!success) {
            _revertWithData(returndata);
        }
        _returnWithData(abi.decode(returndata, (bytes)));
    }

    function _returnWithData(bytes memory returndata) private pure {
        assembly {
            return(add(returndata, 0x20), mload(returndata))
        }
    }

    function _revertWithData(bytes memory returndata) private pure {
        assembly {
            revert(add(returndata, 0x20), mload(returndata))
        }
    }

    function _probeMutable() private returns (bool) {
        // A failed probe consumes the gas forwarded to it. Cap the stipend so a
        // view call does not burn the caller's remaining gas.
        try this.firewallProbeMutable{gas: 30_000}() {
            return true;
        } catch {
            return false;
        }
    }

    function _firewallStorage() private pure returns (FirewallStorage storage $) {
        bytes32 slot = firewallStorageSlot;
        assembly {
            $.slot := slot
        }
    }

    function _implementation() private view returns (address impl) {
        bytes32 slot = firewallImplementationSlot;
        assembly {
            impl := sload(slot)
        }
    }

    function _admin() private view returns (address admin_) {
        bytes32 slot = firewallAdminSlot;
        assembly {
            admin_ := sload(slot)
        }
    }

    function _setImplementation(address impl) private {
        bytes32 slot = firewallImplementationSlot;
        assembly {
            sstore(slot, impl)
        }
    }

    function _setAdmin(address admin_) private {
        bytes32 slot = firewallAdminSlot;
        assembly {
            sstore(slot, admin_)
        }
    }
}
