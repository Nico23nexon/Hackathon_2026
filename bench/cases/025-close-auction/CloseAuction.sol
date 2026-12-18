// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract CloseAuction {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroSeller();
    error AuctionEnded();
    error AuctionStillOpen();
    error BidTooLow();
    error AlreadySettled();
    error TransferFailed();

    bool public initialized;
    bool public settled;
    address public seller;
    address public highestBidder;
    uint256 public highestBid;
    uint256 public endTime;

    function initialize(address seller_, uint256 durationSeconds) external {
        if (initialized) revert AlreadyInitialized();
        if (seller_ == address(0)) revert ZeroSeller();
        initialized = true;
        seller = seller_;
        endTime = block.timestamp + durationSeconds;
    }

    function bid() external payable {
        if (!initialized) revert NotInitialized();
        if (block.timestamp >= endTime) revert AuctionEnded();
        if (msg.value <= highestBid) revert BidTooLow();
        address previousBidder = highestBidder;
        uint256 previousBid = highestBid;
        highestBidder = msg.sender;
        highestBid = msg.value;
        if (previousBidder != address(0)) {
            (bool refunded, ) = previousBidder.call{value: previousBid}("");
            if (!refunded) revert TransferFailed();
        }
    }

    function settle() external {
        if (!initialized) revert NotInitialized();
        if (block.timestamp < endTime) revert AuctionStillOpen();
        if (settled) revert AlreadySettled();
        settled = true;
        uint256 amount = highestBid;
        highestBid = 0;
        if (amount == 0) return;
        (bool ok, ) = highestBidder.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
