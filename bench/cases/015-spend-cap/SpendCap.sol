// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract SpendCap {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroOwner();
    error NotOwner();
    error ZeroAmount();
    error OverCap();
    error InsufficientFunds();
    error TransferFailed();

    bool public initialized;
    address public owner;
    uint256 public cap;

    function initialize(address owner_, uint256 cap_) external {
        if (initialized) revert AlreadyInitialized();
        if (owner_ == address(0)) revert ZeroOwner();
        if (cap_ == 0) revert ZeroAmount();
        initialized = true;
        owner = owner_;
        cap = cap_;
    }

    function deposit() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
    }

    function withdraw(uint256 amount) external {
        if (!initialized) revert NotInitialized();
        if (msg.sender != owner) revert NotOwner();
        if (amount == 0) revert ZeroAmount();
        if (address(this).balance < amount) revert InsufficientFunds();
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
