// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract VestDrop {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroAmount();
    error NothingVested();
    error TransferFailed();

    bool public initialized;
    mapping(address => uint256) public vested;

    function initialize() external {
        if (initialized) revert AlreadyInitialized();
        initialized = true;
    }

    function grant() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
        vested[msg.sender] += msg.value;
    }

    function claim() external {
        if (!initialized) revert NotInitialized();
        uint256 amount = vested[msg.sender];
        if (amount == 0) revert NothingVested();
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
