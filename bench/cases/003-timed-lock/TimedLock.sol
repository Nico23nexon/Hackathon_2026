// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract TimedLock {
    error AlreadyInitialized();
    error NotInitialized();
    error UnlockNotInFuture();
    error DepositsClosed();
    error StillLocked();
    error ZeroAmount();
    error NothingToWithdraw();
    error TransferFailed();

    bool public initialized;
    uint256 public unlockTime;
    mapping(address => uint256) public balances;

    function initialize(uint256 unlockTime_) external {
        if (initialized) revert AlreadyInitialized();
        if (unlockTime_ <= block.timestamp) revert UnlockNotInFuture();
        initialized = true;
        unlockTime = unlockTime_;
    }

    function deposit() external payable {
        if (!initialized) revert NotInitialized();
        if (block.timestamp >= unlockTime) revert DepositsClosed();
        if (msg.value == 0) revert ZeroAmount();
        balances[msg.sender] += msg.value;
    }

    function withdraw() external {
        if (!initialized) revert NotInitialized();
        if (block.timestamp < unlockTime) revert StillLocked();
        uint256 amount = balances[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        balances[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
