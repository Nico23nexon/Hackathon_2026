// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {CloseAuction} from "../src/Target.sol";

contract SettlePaysSellerPropertyTest is Harness {
    CloseAuction internal target;
    address internal seller = makeAddr("seller");
    address internal bidder = makeAddr("bidder");
    uint256 internal endTime;

    function setUp() public {
        target = CloseAuction(
            payable(
                deployTarget(
                    type(CloseAuction).creationCode,
                    abi.encodeCall(CloseAuction.initialize, (seller, 1 days))
                )
            )
        );
        endTime = target.endTime();
    }

    function test_settlePaysSellerWinningBid() public {
        vm.deal(bidder, 2 ether);
        vm.deal(seller, 0);
        vm.prank(bidder);
        target.bid{value: 2 ether}();
        vm.warp(endTime);
        target.settle();
        assertEq(seller.balance, 2 ether);
        assertEq(bidder.balance, 0);
        assertEq(address(target).balance, 0);
    }
}
