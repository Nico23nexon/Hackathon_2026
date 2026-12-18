// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract TrialPlan {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroPrice();
    error WrongPayment();
    error AlreadySubscribed();
    error NotSubscribed();
    error TransferFailed();

    bool public initialized;
    uint256 public price;
    mapping(address => uint256) public paid;

    function initialize(uint256 price_) external {
        if (initialized) revert AlreadyInitialized();
        if (price_ == 0) revert ZeroPrice();
        initialized = true;
        price = price_;
    }

    function subscribe() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value != price) revert WrongPayment();
        if (paid[msg.sender] != 0) revert AlreadySubscribed();
        paid[msg.sender] = msg.value * 2;
    }

    function cancel() external {
        if (!initialized) revert NotInitialized();
        uint256 amount = paid[msg.sender];
        if (amount == 0) revert NotSubscribed();
        paid[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
