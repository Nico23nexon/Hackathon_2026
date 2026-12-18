// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract PairSplitter {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroRecipient();
    error ZeroAmount();
    error OddAmount();
    error TransferFailed();

    bool public initialized;
    address public left;
    address public right;

    function initialize(address left_, address right_) external {
        if (initialized) revert AlreadyInitialized();
        if (left_ == address(0) || right_ == address(0)) revert ZeroRecipient();
        initialized = true;
        left = left_;
        right = right_;
    }

    function split() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
        if (msg.value % 2 != 0) revert OddAmount();
        uint256 half = msg.value / 2;
        (bool leftOk, ) = left.call{value: half}("");
        if (!leftOk) revert TransferFailed();
        (bool rightOk, ) = right.call{value: half}("");
        if (!rightOk) revert TransferFailed();
    }
}
