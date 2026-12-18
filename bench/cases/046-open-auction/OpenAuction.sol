// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract OpenAuction {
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
    address public leader;
    uint256 public leadingBid;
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
        if (msg.value <= leadingBid) revert BidTooLow();
        address prev = leader;
        uint256 prevBid = leadingBid;
        leader = msg.sender;
        leadingBid = msg.value;
        if (prev != address(0)) {
            (bool ok, ) = prev.call{value: prevBid}("");
            if (!ok) revert TransferFailed();
        }
    }

    function settle() external {
        if (!initialized) revert NotInitialized();
        if (block.timestamp < endTime) revert AuctionStillOpen();
        if (settled) revert AlreadySettled();
        settled = true;
        uint256 amount = leadingBid;
        leadingBid = 0;
        if (amount == 0) return;
        (bool ok, ) = seller.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
