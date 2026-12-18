// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract FairFund {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroHost();
    error ZeroGoal();
    error Closed();
    error StillOpen();
    error GoalMet();
    error GoalMissed();
    error NotHost();
    error ZeroAmount();
    error NothingToRefund();
    error TransferFailed();

    bool public initialized;
    address public host;
    uint256 public goal;
    uint256 public deadline;
    uint256 public raised;
    mapping(address => uint256) public gifts;

    function initialize(address host_, uint256 goal_, uint256 durationSeconds) external {
        if (initialized) revert AlreadyInitialized();
        if (host_ == address(0)) revert ZeroHost();
        if (goal_ == 0) revert ZeroGoal();
        initialized = true;
        host = host_;
        goal = goal_;
        deadline = block.timestamp + durationSeconds;
    }

    function give() external payable {
        if (!initialized) revert NotInitialized();
        if (block.timestamp >= deadline) revert Closed();
        if (msg.value == 0) revert ZeroAmount();
        gifts[msg.sender] += msg.value;
        raised += msg.value;
    }

    function claim() external {
        if (!initialized) revert NotInitialized();
        if (block.timestamp < deadline) revert StillOpen();
        if (raised < goal) revert GoalMissed();
        if (msg.sender != host) revert NotHost();
        uint256 amount = address(this).balance;
        (bool ok, ) = host.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    function refund() external {
        if (!initialized) revert NotInitialized();
        if (block.timestamp < deadline) revert StillOpen();
        if (raised >= goal) revert GoalMet();
        uint256 amount = gifts[msg.sender];
        if (amount == 0) revert NothingToRefund();
        gifts[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
