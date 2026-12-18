// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract GuardVault {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroOwner();
    error ZeroAmount();
    error InsufficientFunds();
    error TransferFailed();

    bool public initialized;
    address public owner;

    function initialize(address owner_) external {
        if (initialized) revert AlreadyInitialized();
        if (owner_ == address(0)) revert ZeroOwner();
        initialized = true;
        owner = owner_;
    }

    function deposit() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
    }

    function changeOwner(address newOwner) external {
        if (!initialized) revert NotInitialized();
        if (newOwner == address(0)) revert ZeroOwner();
        owner = newOwner;
    }

    function withdraw(uint256 amount) external {
        if (!initialized) revert NotInitialized();
        if (msg.sender != owner) revert ZeroOwner();
        if (address(this).balance < amount) revert InsufficientFunds();
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
