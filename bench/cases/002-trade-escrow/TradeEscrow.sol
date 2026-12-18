// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract TradeEscrow {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroAmount();
    error ZeroPayee();
    error SelfPayee();
    error UnknownDeal();
    error DealClosed();
    error NotPayer();
    error TransferFailed();

    struct Deal {
        address payer;
        address payee;
        uint256 amount;
        bool open;
    }

    bool public initialized;
    uint256 public nextId;
    mapping(uint256 => Deal) public deals;

    function initialize() external {
        if (initialized) revert AlreadyInitialized();
        initialized = true;
    }

    function open(address payee) external payable returns (uint256 id) {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
        if (payee == address(0)) revert ZeroPayee();
        if (payee == msg.sender) revert SelfPayee();

        id = nextId;
        nextId = id + 1;
        deals[id] = Deal({payer: msg.sender, payee: payee, amount: msg.value, open: true});
    }

    function release(uint256 id) external {
        if (!initialized) revert NotInitialized();
        Deal storage deal = deals[id];
        if (deal.payer == address(0)) revert UnknownDeal();
        if (!deal.open) revert DealClosed();
        if (msg.sender != deal.payer) revert NotPayer();

        deal.open = false;
        uint256 amount = deal.amount;
        deal.amount = 0;
        address recipient = deal.payer;
        (bool ok, ) = recipient.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    function refund(uint256 id) external {
        if (!initialized) revert NotInitialized();
        Deal storage deal = deals[id];
        if (deal.payer == address(0)) revert UnknownDeal();
        if (!deal.open) revert DealClosed();
        if (msg.sender != deal.payer) revert NotPayer();

        deal.open = false;
        uint256 amount = deal.amount;
        deal.amount = 0;
        (bool ok, ) = deal.payer.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
