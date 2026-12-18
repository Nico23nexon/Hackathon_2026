// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract GrantDesk {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroRecipient();
    error ZeroAmount();
    error AlreadyPosted();
    error NothingPosted();
    error TransferFailed();

    bool public initialized;
    address public recipient;
    uint256 public grant;

    function initialize() external {
        if (initialized) revert AlreadyInitialized();
        initialized = true;
    }

    function post(address recipient_) external payable {
        if (!initialized) revert NotInitialized();
        if (recipient_ == address(0)) revert ZeroRecipient();
        if (msg.value == 0) revert ZeroAmount();
        if (grant != 0) revert AlreadyPosted();
        recipient = recipient_;
        grant = msg.value;
    }

    function claim() external {
        if (!initialized) revert NotInitialized();
        if (grant == 0) revert NothingPosted();
        uint256 amount = grant;
        grant = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
