// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract SafeLedger {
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

    function withdraw(uint256 amount) external {
        if (!initialized) revert NotInitialized();
        if (balances[msg.sender] < amount) revert InsufficientCredit();
        balances[msg.sender] -= amount;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
