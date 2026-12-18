// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract CashBook {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroAmount();
    error PoolTooSmall();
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
        if (amount == 0) revert ZeroAmount();
        if (address(this).balance < amount) revert PoolTooSmall();
        unchecked {
            balances[msg.sender] -= amount;
        }
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
