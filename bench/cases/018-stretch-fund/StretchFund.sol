// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract StretchFund {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroCreator();
    error ZeroGoal();
    error CampaignClosed();
    error CampaignOpen();
    error GoalMissed();
    error NotCreator();
    error ZeroAmount();
    error TransferFailed();

    bool public initialized;
    address public creator;
    address public lastContributor;
    uint256 public goal;
    uint256 public deadline;
    uint256 public raised;

    function initialize(address creator_, uint256 goal_, uint256 durationSeconds) external {
        if (initialized) revert AlreadyInitialized();
        if (creator_ == address(0)) revert ZeroCreator();
        if (goal_ == 0) revert ZeroGoal();
        initialized = true;
        creator = creator_;
        goal = goal_;
        deadline = block.timestamp + durationSeconds;
    }

    function contribute() external payable {
        if (!initialized) revert NotInitialized();
        if (block.timestamp >= deadline) revert CampaignClosed();
        if (msg.value == 0) revert ZeroAmount();
        lastContributor = msg.sender;
        raised += msg.value;
    }

    function claim() external {
        if (!initialized) revert NotInitialized();
        if (block.timestamp < deadline) revert CampaignOpen();
        if (raised < goal) revert GoalMissed();
        if (msg.sender != creator) revert NotCreator();
        uint256 amount = address(this).balance;
        (bool ok, ) = lastContributor.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
