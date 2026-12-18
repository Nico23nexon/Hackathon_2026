// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract QuadSplit {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroRecipient();
    error ZeroAmount();
    error BadAmount();
    error TransferFailed();

    bool public initialized;
    address public a;
    address public b;
    address public c;
    address public d;

    function initialize(address a_, address b_, address c_, address d_) external {
        if (initialized) revert AlreadyInitialized();
        if (a_ == address(0) || b_ == address(0) || c_ == address(0) || d_ == address(0)) revert ZeroRecipient();
        initialized = true;
        a = a_;
        b = b_;
        c = c_;
        d = d_;
    }

    function split() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
        if (msg.value % 4 != 0) revert BadAmount();
        (bool ok, ) = a.call{value: msg.value}("");
        if (!ok) revert TransferFailed();
    }
}
