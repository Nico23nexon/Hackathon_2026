// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract PrizePot {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroAmount();
    error NoEntries();
    error TransferFailed();

    bool public initialized;
    address[] public entrants;

    function initialize() external {
        if (initialized) revert AlreadyInitialized();
        initialized = true;
    }

    function enter() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
        entrants.push(msg.sender);
    }

    function award() external {
        if (!initialized) revert NotInitialized();
        if (entrants.length == 0) revert NoEntries();
        uint256 amount = address(this).balance;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
