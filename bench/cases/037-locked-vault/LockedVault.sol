// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract LockedVault {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroOwner();
    error NotOwner();
    error StillLocked();
    error UnlockNotInFuture();
    error ZeroAmount();
    error InsufficientFunds();
    error TransferFailed();

    bool public initialized;
    address public owner;
    uint256 public unlockTime;

    function initialize(address owner_, uint256 unlockTime_) external {
        if (initialized) revert AlreadyInitialized();
        if (owner_ == address(0)) revert ZeroOwner();
        if (unlockTime_ <= block.timestamp) revert UnlockNotInFuture();
        initialized = true;
        owner = owner_;
        unlockTime = unlockTime_;
    }

    function deposit() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
    }

    function withdraw(uint256 amount) external {
        if (!initialized) revert NotInitialized();
        if (msg.sender != owner) revert NotOwner();
        if (block.timestamp < unlockTime) revert StillLocked();
        if (address(this).balance < amount) revert InsufficientFunds();
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
