// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract MonthPass {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroMerchant();
    error ZeroPrice();
    error WrongPayment();
    error AlreadySubscribed();
    error NotSubscribed();
    error NotMerchant();
    error TransferFailed();

    bool public initialized;
    address public merchant;
    uint256 public price;
    mapping(address => uint256) public paid;

    function initialize(address merchant_, uint256 price_) external {
        if (initialized) revert AlreadyInitialized();
        if (merchant_ == address(0)) revert ZeroMerchant();
        if (price_ == 0) revert ZeroPrice();
        initialized = true;
        merchant = merchant_;
        price = price_;
    }

    function subscribe() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value != price) revert WrongPayment();
        if (paid[msg.sender] != 0) revert AlreadySubscribed();
        paid[msg.sender] = msg.value;
    }

    function cancel() external {
        if (!initialized) revert NotInitialized();
        uint256 amount = paid[msg.sender];
        if (amount == 0) revert NotSubscribed();
        paid[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    function settle(address subscriber) external {
        if (!initialized) revert NotInitialized();
        if (msg.sender != merchant) revert NotMerchant();
        uint256 amount = paid[subscriber];
        if (amount == 0) revert NotSubscribed();
        paid[subscriber] = 0;
        (bool ok, ) = merchant.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
