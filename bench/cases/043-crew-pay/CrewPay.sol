// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract CrewPay {
    error AlreadyInitialized();
    error NotInitialized();
    error NotBoss();
    error ZeroAddress();
    error ZeroAmount();
    error InsufficientFunds();
    error TransferFailed();

    bool public initialized;
    address public boss;
    mapping(address => uint256) public wages;

    function initialize(address boss_) external {
        if (initialized) revert AlreadyInitialized();
        if (boss_ == address(0)) revert ZeroAddress();
        initialized = true;
        boss = boss_;
    }

    function fund() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.sender != boss) revert NotBoss();
        if (msg.value == 0) revert ZeroAmount();
    }

    function setWage(address worker, uint256 amount) external {
        if (!initialized) revert NotInitialized();
        if (msg.sender != boss) revert NotBoss();
        if (worker == address(0)) revert ZeroAddress();
        wages[worker] = amount;
    }

    function pay(address worker) external {
        if (!initialized) revert NotInitialized();
        if (msg.sender != boss) revert NotBoss();
        uint256 amount = wages[worker];
        if (amount == 0) revert ZeroAmount();
        if (address(this).balance < amount) revert InsufficientFunds();
        wages[worker] = 0;
        (bool ok, ) = worker.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
