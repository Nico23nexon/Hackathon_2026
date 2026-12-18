// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract DutchSale {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroSeller();
    error ZeroPrice();
    error AlreadySold();
    error PaymentTooLow();
    error TransferFailed();

    bool public initialized;
    bool public sold;
    address public seller;
    uint256 public price;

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
        if (sold) revert AlreadySold();
        if (msg.value < price) revert PaymentTooLow();
        sold = true;
        (bool ok, ) = msg.sender.call{value: msg.value}("");
        if (!ok) revert TransferFailed();
    }
}
