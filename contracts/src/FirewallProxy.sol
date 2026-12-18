// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title FirewallProxy
/// @notice EIP-1967 proxy that delegatecalls an implementation and enforces
///         firewall rules before and after each forwarded call.
/// @dev Part 1 implements NO_REENTRANCY only. The proxy starts with zero rules.
///      View calls that fail the mutability probe are forwarded through a self
///      STATICCALL so a failed probe cannot skip the rules on a mutable path.
///      On that view path `msg.sender` inside the implementation is this proxy,
///      not the original caller.
contract FirewallProxy {
    error FirewallBlocked(uint8 ruleType);
    error NotAdmin();
    error NotSelf();
    error InvalidImplementation();
    error InvalidAdmin();
    error UnsupportedRule(uint8 ruleType);
    error MutableStaticDelegate();

    event RuleEnabledUpdated(uint8 indexed ruleType, bool enabled);
    event ImplementationUpgraded(address indexed implementation);

    /// @dev Index 0 in shared RULE_TYPES: NO_REENTRANCY.
    uint8 internal constant RULE_NO_REENTRANCY = 0;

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

    function firewallSetRuleEnabled(uint8 ruleType, bool enabled) external {
        if (msg.sender != _admin()) revert NotAdmin();
        if (ruleType != RULE_NO_REENTRANCY) revert UnsupportedRule(ruleType);
        _firewallStorage().ruleEnabled[ruleType] = enabled;
        emit RuleEnabledUpdated(ruleType, enabled);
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
        if (!$.ruleEnabled[RULE_NO_REENTRANCY]) return;
        if ($.entered) revert FirewallBlocked(RULE_NO_REENTRANCY);
        $.entered = true;
    }

    function _checkRulesAfter(FirewallStorage storage $, uint256 balanceBefore) private {
        $.lastBalanceBefore = balanceBefore;
        if (!$.ruleEnabled[RULE_NO_REENTRANCY]) return;
        $.entered = false;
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
