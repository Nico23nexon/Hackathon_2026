// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title FirewallProxy
/// @notice EIP-1967 proxy that delegatecalls an implementation and enforces
///         firewall rules before and after each forwarded call.
/// @dev Part 1 implements NO_REENTRANCY only. Other rule types are not checked.
contract FirewallProxy {
    error FirewallBlocked(uint8 ruleType);
    error NotAdmin();
    error NotSelf();
    error InvalidImplementation();
    error InvalidAdmin();
    error UnsupportedRule(uint8 ruleType);

    event RuleEnabledUpdated(uint8 indexed ruleType, bool enabled);
    event ImplementationUpgraded(address indexed implementation);

    uint8 public constant RULE_NO_REENTRANCY = 0;

    /// @dev bytes32(uint256(keccak256("eip1967.proxy.implementation")) - 1)
    bytes32 private constant IMPLEMENTATION_SLOT =
        0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc;

    /// @dev bytes32(uint256(keccak256("eip1967.proxy.admin")) - 1)
    bytes32 private constant ADMIN_SLOT =
        0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103;

    /// @dev ERC-7201 slot for namespace "firewall.FirewallProxy".
    bytes32 private constant FIREWALL_STORAGE_LOCATION =
        0x52ebb68a52bd0ff45d07efe17e4b1d292d6f930aaf0614fdbeabe72b04a93e00;

    struct FirewallStorage {
        bool entered;
        uint256 lastBalanceBefore;
        mapping(uint8 => bool) ruleEnabled;
    }

    constructor(address implementation_, address admin_) {
        if (implementation_.code.length == 0) revert InvalidImplementation();
        if (admin_ == address(0)) revert InvalidAdmin();
        _setImplementation(implementation_);
        _setAdmin(admin_);
        _firewallStorage().ruleEnabled[RULE_NO_REENTRANCY] = true;
    }

    function implementation() external view returns (address) {
        return _implementation();
    }

    function admin() external view returns (address) {
        return _admin();
    }

    function isRuleEnabled(uint8 ruleType) external view returns (bool) {
        return _firewallStorage().ruleEnabled[ruleType];
    }

    function lastBalanceBefore() external view returns (uint256) {
        return _firewallStorage().lastBalanceBefore;
    }

    function setRuleEnabled(uint8 ruleType, bool enabled) external {
        if (msg.sender != _admin()) revert NotAdmin();
        if (ruleType != RULE_NO_REENTRANCY) revert UnsupportedRule(ruleType);
        _firewallStorage().ruleEnabled[ruleType] = enabled;
        emit RuleEnabledUpdated(ruleType, enabled);
    }

    function upgradeTo(address newImplementation) external {
        if (msg.sender != _admin()) revert NotAdmin();
        if (newImplementation.code.length == 0) revert InvalidImplementation();
        _setImplementation(newImplementation);
        emit ImplementationUpgraded(newImplementation);
    }

    /// @dev Self-call used only to detect STATICCALL. The probe writes storage,
    ///      so it fails under STATICCALL and view calls skip the rule hooks.
    function probeMutable() external {
        if (msg.sender != address(this)) revert NotSelf();
        FirewallStorage storage $ = _firewallStorage();
        $.lastBalanceBefore = $.lastBalanceBefore;
    }

    receive() external payable {
        _fallback();
    }

    fallback() external payable {
        _fallback();
    }

    function _fallback() private {
        address impl = _implementation();

        // View calls arrive as STATICCALL and cannot write the reentrancy lock.
        if (_isStaticCall()) {
            _delegateAndReturn(impl);
        }

        // ETH for this call is already credited, so subtract msg.value.
        uint256 balanceBefore = address(this).balance - msg.value;
        FirewallStorage storage $ = _firewallStorage();
        $.lastBalanceBefore = balanceBefore;

        _checkRulesBefore($);

        (bool success, bytes memory returndata) = impl.delegatecall(msg.data);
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
        // Keep the pre-call balance available for later outflow rules.
        $.lastBalanceBefore = balanceBefore;
        if (!$.ruleEnabled[RULE_NO_REENTRANCY]) return;
        $.entered = false;
    }

    function _delegateAndReturn(address impl) private {
        (bool success, bytes memory returndata) = impl.delegatecall(msg.data);
        if (!success) {
            _revertWithData(returndata);
        }
        _returnWithData(returndata);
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

    function _isStaticCall() private returns (bool) {
        // A failed STATICCALL probe consumes the gas forwarded to it. Cap the
        // stipend so a view call does not burn the caller's remaining gas.
        try this.probeMutable{gas: 30_000}() {
            return false;
        } catch {
            return true;
        }
    }

    function _firewallStorage() private pure returns (FirewallStorage storage $) {
        bytes32 slot = FIREWALL_STORAGE_LOCATION;
        assembly {
            $.slot := slot
        }
    }

    function _implementation() private view returns (address impl) {
        bytes32 slot = IMPLEMENTATION_SLOT;
        assembly {
            impl := sload(slot)
        }
    }

    function _admin() private view returns (address admin_) {
        bytes32 slot = ADMIN_SLOT;
        assembly {
            admin_ := sload(slot)
        }
    }

    function _setImplementation(address impl) private {
        bytes32 slot = IMPLEMENTATION_SLOT;
        assembly {
            sstore(slot, impl)
        }
    }

    function _setAdmin(address admin_) private {
        bytes32 slot = ADMIN_SLOT;
        assembly {
            sstore(slot, admin_)
        }
    }
}
