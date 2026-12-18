// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {OpenAuction} from "../src/Target.sol";

contract BidRefundAndSettlePropertyTest is Harness {
    OpenAuction internal target;
    address internal seller = makeAddr("seller");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    uint256 internal endTime;

    function setUp() public {
        target = OpenAuction(payable(deployTarget(type(OpenAuction).creationCode, abi.encodeCall(OpenAuction.initialize, (seller, 1 days)))));
        endTime = target.endTime();
    }

    function test_outbidRefundsAndSellerIsPaid() public {
        vm.deal(alice, 1 ether);
        vm.deal(bob, 2 ether);
        vm.deal(seller, 0);
        vm.prank(alice);
        target.bid{value: 1 ether}();
        vm.prank(bob);
        target.bid{value: 2 ether}();
        assertEq(alice.balance, 1 ether);
        vm.warp(endTime);
        target.settle();
        assertEq(seller.balance, 2 ether);
        assertEq(address(target).balance, 0);
    }
}
