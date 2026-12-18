// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract RewardPit {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroAmount();
    error NothingToClaim();
    error TransferFailed();

    bool public initialized;
    mapping(address => uint256) public shares;

    function initialize() external {
        if (initialized) revert AlreadyInitialized();
        initialized = true;
    }

    function enter() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
        shares[msg.sender] += msg.value;
    }

    function claim() external {
        if (!initialized) revert NotInitialized();
        uint256 amount = shares[msg.sender];
        if (amount == 0) revert NothingToClaim();
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
