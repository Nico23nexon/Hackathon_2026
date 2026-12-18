// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract GoalFund {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroCreator();
    error CampaignClosed();
    error CampaignOpen();
    error GoalReached();
    error GoalMissed();
    error NotCreator();
    error ZeroAmount();
    error NothingToRefund();
    error TransferFailed();

    bool public initialized;
    address public creator;
    uint256 public goal;
    uint256 public deadline;
    uint256 public raised;
    mapping(address => uint256) public contributions;

    function initialize(address creator_, uint256 goal_, uint256 durationSeconds) external {
        if (initialized) revert AlreadyInitialized();
        if (creator_ == address(0)) revert ZeroCreator();
        if (goal_ == 0) revert ZeroAmount();
        initialized = true;
        creator = creator_;
        goal = goal_;
        deadline = block.timestamp + durationSeconds;
    }

    function contribute() external payable {
        if (!initialized) revert NotInitialized();
        if (block.timestamp >= deadline) revert CampaignClosed();
        if (msg.value == 0) revert ZeroAmount();
        contributions[msg.sender] += msg.value;
        raised += msg.value;
    }

    function claim() external {
        if (!initialized) revert NotInitialized();
        if (block.timestamp < deadline) revert CampaignOpen();
        if (raised < goal) revert GoalMissed();
        if (msg.sender != creator) revert NotCreator();
        uint256 amount = address(this).balance;
        (bool ok, ) = creator.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    function refund() external {
        if (!initialized) revert NotInitialized();
        if (block.timestamp < deadline) revert CampaignOpen();
        if (raised >= goal) revert GoalReached();
        uint256 amount = contributions[msg.sender];
        if (amount == 0) revert NothingToRefund();
        contributions[msg.sender] = 0;
        (bool ok, ) = creator.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
