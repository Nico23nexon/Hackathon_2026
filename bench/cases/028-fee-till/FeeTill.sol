// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract FeeTill {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroOwner();
    error NotOwner();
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

    function collectFee() external {
        if (!initialized) revert NotInitialized();
        if (address(this).balance < 1 ether) revert InsufficientFunds();
        (bool ok, ) = msg.sender.call{value: 1 ether}("");
        if (!ok) revert TransferFailed();
    }

    function withdraw(uint256 amount) external {
        if (!initialized) revert NotInitialized();
        if (msg.sender != owner) revert NotOwner();
        if (address(this).balance < amount) revert InsufficientFunds();
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
