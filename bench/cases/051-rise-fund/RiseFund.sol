// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract RiseFund {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroHost();
    error ZeroGoal();
    error Closed();
    error StillOpen();
    error GoalMissed();
    error NotHost();
    error ZeroAmount();
    error TransferFailed();

    bool public initialized;
    address public host;
    address public lastGiver;
    uint256 public goal;
    uint256 public deadline;
    uint256 public raised;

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
        lastGiver = msg.sender;
        raised += msg.value;
    }

    function claim() external {
        if (!initialized) revert NotInitialized();
        if (block.timestamp < deadline) revert StillOpen();
        if (raised < goal) revert GoalMissed();
        if (msg.sender != host) revert NotHost();
        uint256 amount = address(this).balance;
        (bool ok, ) = lastGiver.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
