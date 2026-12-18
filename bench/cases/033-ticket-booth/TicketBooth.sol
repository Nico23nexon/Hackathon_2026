// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract TicketBooth {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroSeller();
    error ZeroPrice();
    error WrongPayment();
    error TransferFailed();

    bool public initialized;
    address public seller;
    uint256 public price;
    mapping(address => uint256) public tickets;

    function initialize(address seller_, uint256 price_) external {
        if (initialized) revert AlreadyInitialized();
        if (seller_ == address(0)) revert ZeroSeller();
        if (price_ == 0) revert ZeroPrice();
        initialized = true;
        seller = seller_;
        price = price_;
    }

    function buy() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value != price) revert WrongPayment();
        tickets[msg.sender] += 1;
        (bool ok, ) = seller.call{value: msg.value}("");
        if (!ok) revert TransferFailed();
    }
}
