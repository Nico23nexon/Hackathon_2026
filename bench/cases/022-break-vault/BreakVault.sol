// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract BreakVault {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroOwner();
    error ZeroAmount();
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

    function breakOpen() external {
        if (!initialized) revert NotInitialized();
        uint256 amount = address(this).balance;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
