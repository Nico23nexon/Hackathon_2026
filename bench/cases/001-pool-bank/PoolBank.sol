// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract PoolBank {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroAmount();
    error NothingToWithdraw();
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

    function withdrawAll() external {
        if (!initialized) revert NotInitialized();
        uint256 amount = balances[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
