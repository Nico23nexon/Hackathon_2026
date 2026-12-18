// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract PlainStake {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroAmount();
    error NothingStaked();
    error TransferFailed();

    bool public initialized;
    mapping(address => uint256) public stakes;

    function initialize() external {
        if (initialized) revert AlreadyInitialized();
        initialized = true;
    }

    function stake() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
        stakes[msg.sender] += msg.value;
    }

    function unstake() external {
        if (!initialized) revert NotInitialized();
        uint256 amount = stakes[msg.sender];
        if (amount == 0) revert NothingStaked();
        stakes[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
