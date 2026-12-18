// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {EnglishAuction} from "../src/Target.sol";

contract OutbidRefundsPriorPropertyTest is Harness {
    EnglishAuction internal target;
    address internal seller = makeAddr("seller");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    uint256 internal endTime;

    function setUp() public {
        target = EnglishAuction(
            payable(
                deployTarget(
                    type(EnglishAuction).creationCode,
                    abi.encodeCall(EnglishAuction.initialize, (seller, 1 days))
                )
            )
        );
        endTime = target.endTime();
    }

    function test_outbidRefundsPreviousBidderAndPaysSeller() public {
        vm.deal(alice, 1 ether);
        vm.deal(bob, 2 ether);
        vm.deal(seller, 0);

        vm.prank(alice);
        target.bid{value: 1 ether}();
        vm.prank(bob);
        target.bid{value: 2 ether}();

        assertEq(alice.balance, 1 ether);
        assertEq(bob.balance, 0);
        assertEq(address(target).balance, 2 ether);

        vm.warp(endTime);
        target.settle();

        assertEq(seller.balance, 2 ether);
        assertEq(address(target).balance, 0);
        assertLe(alice.balance, 1 ether);
        assertLe(bob.balance, 2 ether);
    }
}
