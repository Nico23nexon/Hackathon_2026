// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract TipPool {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroAmount();
    error NothingToWithdraw();
    error TransferFailed();

    bool public initialized;
    mapping(address => uint256) public tips;

    function initialize() external {
        if (initialized) revert AlreadyInitialized();
        initialized = true;
    }

    function tip() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
        tips[msg.sender] += msg.value;
    }

    function withdrawAll() external {
        if (!initialized) revert NotInitialized();
        if (tips[msg.sender] == 0) revert NothingToWithdraw();
        uint256 amount = address(this).balance;
        tips[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
