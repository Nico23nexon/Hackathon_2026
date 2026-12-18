// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract EvenSplit {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroRecipient();
    error ZeroAmount();
    error OddAmount();
    error TransferFailed();

    bool public initialized;
    address public north;
    address public south;

    function initialize(address north_, address south_) external {
        if (initialized) revert AlreadyInitialized();
        if (north_ == address(0) || south_ == address(0)) revert ZeroRecipient();
        initialized = true;
        north = north_;
        south = south_;
    }

    function split() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
        if (msg.value % 2 != 0) revert OddAmount();
        uint256 half = msg.value / 2;
        (bool northOk, ) = north.call{value: half}("");
        if (!northOk) revert TransferFailed();
        (bool southOk, ) = south.call{value: half}("");
        if (!southOk) revert TransferFailed();
    }
}
