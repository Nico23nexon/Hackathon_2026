// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract PotDraw {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroAmount();
    error NoPlayers();
    error TransferFailed();

    bool public initialized;
    address[] public players;

    function initialize() external {
        if (initialized) revert AlreadyInitialized();
        initialized = true;
    }

    function enter() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
        players.push(msg.sender);
    }

    function draw() external {
        if (!initialized) revert NotInitialized();
        if (players.length == 0) revert NoPlayers();
        uint256 amount = address(this).balance;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
