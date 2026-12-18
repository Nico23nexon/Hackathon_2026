// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract FamilyBank {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroAmount();
    error InsufficientCredit();
    error TransferFailed();

    bool public initialized;
    mapping(address => uint256) public balances;

    function initialize() external {
        if (initialized) revert AlreadyInitialized();
        initialized = true;
    }

    function deposit() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
        balances[msg.sender] += msg.value;
    }

    function pull(address from, uint256 amount) external {
        if (!initialized) revert NotInitialized();
        if (balances[from] < amount) revert InsufficientCredit();
        balances[from] -= amount;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
