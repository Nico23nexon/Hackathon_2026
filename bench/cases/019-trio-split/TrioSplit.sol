// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract TrioSplit {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroRecipient();
    error ZeroAmount();
    error BadAmount();
    error TransferFailed();

    bool public initialized;
    address public first;
    address public second;
    address public third;

    function initialize(address first_, address second_, address third_) external {
        if (initialized) revert AlreadyInitialized();
        if (first_ == address(0) || second_ == address(0) || third_ == address(0)) revert ZeroRecipient();
        initialized = true;
        first = first_;
        second = second_;
        third = third_;
    }

    function split() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
        if (msg.value % 3 != 0) revert BadAmount();
        (bool ok, ) = first.call{value: msg.value}("");
        if (!ok) revert TransferFailed();
    }
}
