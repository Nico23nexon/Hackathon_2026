// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title SampleBank
/// @notice Native AVAX bank used for local regression tests.
/// @dev Withdraw updates the caller balance after the external call, so a
///      reentrant receiver can be paid more than once from the same balance.
///      Protected deployments call initialize(); the constructor only locks
///      the implementation instance so strangers cannot initialize it.
contract SampleBank {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroAmount();
    error InsufficientBalance();
    error TransferFailed();

    bool public initialized;
    mapping(address => uint256) public balances;
    uint256 public totalAccounted;

    constructor() {
        // Runs only on a directly deployed instance. Proxy storage stays clear,
        // so initialize() still runs once through the proxy.
        initialized = true;
    }

    function initialize() external {
        if (initialized) revert AlreadyInitialized();
        initialized = true;
    }

    function deposit() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
        balances[msg.sender] += msg.value;
        totalAccounted += msg.value;
    }

    function withdraw() external {
        if (!initialized) revert NotInitialized();

        uint256 amount = balances[msg.sender];
        if (amount == 0) revert InsufficientBalance();

        (bool success, bytes memory returndata) = msg.sender.call{value: amount}("");
        if (!success) {
            _revertWithData(returndata);
        }

        balances[msg.sender] = 0;
        totalAccounted -= amount;
    }

    /// @dev Preserve the callee revert data. A plain "transfer failed" would hide
    ///      FirewallBlocked(ruleType) from the outer transaction.
    function _revertWithData(bytes memory returndata) private pure {
        if (returndata.length == 0) revert TransferFailed();
        assembly {
            revert(add(returndata, 0x20), mload(returndata))
        }
    }
}
