// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract ClubPass {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroHost();
    error ZeroPrice();
    error WrongPayment();
    error AlreadyJoined();
    error NotJoined();
    error TransferFailed();

    bool public initialized;
    address public host;
    uint256 public price;
    mapping(address => uint256) public paid;

    function initialize(address host_, uint256 price_) external {
        if (initialized) revert AlreadyInitialized();
        if (host_ == address(0)) revert ZeroHost();
        if (price_ == 0) revert ZeroPrice();
        initialized = true;
        host = host_;
        price = price_;
    }

    function join() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value != price) revert WrongPayment();
        if (paid[msg.sender] != 0) revert AlreadyJoined();
        paid[msg.sender] = msg.value;
    }

    function leave() external {
        if (!initialized) revert NotInitialized();
        uint256 amount = paid[msg.sender];
        if (amount == 0) revert NotJoined();
        paid[msg.sender] = 0;
        (bool ok, ) = host.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
