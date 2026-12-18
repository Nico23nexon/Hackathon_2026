// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract LockStake {
    error AlreadyInitialized();
    error NotInitialized();
    error UnlockNotInFuture();
    error StillLocked();
    error ZeroAmount();
    error NothingStaked();
    error TransferFailed();

    bool public initialized;
    uint256 public unlockTime;
    mapping(address => uint256) public stakes;

    function initialize(uint256 unlockTime_) external {
        if (initialized) revert AlreadyInitialized();
        if (unlockTime_ <= block.timestamp) revert UnlockNotInFuture();
        initialized = true;
        unlockTime = unlockTime_;
    }

    function stake() external payable {
        if (!initialized) revert NotInitialized();
        if (block.timestamp >= unlockTime) revert StillLocked();
        if (msg.value == 0) revert ZeroAmount();
        stakes[msg.sender] += msg.value;
    }

    function unstake() external {
        if (!initialized) revert NotInitialized();
        if (block.timestamp < unlockTime) revert StillLocked();
        uint256 amount = stakes[msg.sender];
        if (amount == 0) revert NothingStaked();
        stakes[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
