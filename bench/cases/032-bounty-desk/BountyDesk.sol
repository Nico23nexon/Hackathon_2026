// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract BountyDesk {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroHunter();
    error ZeroAmount();
    error AlreadyPosted();
    error NothingPosted();
    error TransferFailed();

    bool public initialized;
    address public hunter;
    uint256 public bounty;

    function initialize() external {
        if (initialized) revert AlreadyInitialized();
        initialized = true;
    }

    function post(address hunter_) external payable {
        if (!initialized) revert NotInitialized();
        if (hunter_ == address(0)) revert ZeroHunter();
        if (msg.value == 0) revert ZeroAmount();
        if (bounty != 0) revert AlreadyPosted();
        hunter = hunter_;
        bounty = msg.value;
    }

    function claim() external {
        if (!initialized) revert NotInitialized();
        if (bounty == 0) revert NothingPosted();
        uint256 amount = bounty;
        bounty = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
