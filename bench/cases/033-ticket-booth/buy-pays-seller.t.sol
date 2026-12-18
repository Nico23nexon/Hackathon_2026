// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {TicketBooth} from "../src/Target.sol";

contract BuyPaysSellerPropertyTest is Harness {
    TicketBooth internal target;
    address internal seller = makeAddr("seller");
    address internal buyer = makeAddr("buyer");

    function setUp() public {
        target = TicketBooth(
            payable(
                deployTarget(
                    type(TicketBooth).creationCode,
                    abi.encodeCall(TicketBooth.initialize, (seller, 1 ether))
                )
            )
        );
    }

    function test_buyPaysSellerAndKeepsBoothEmpty() public {
        vm.deal(buyer, 1 ether);
        vm.deal(seller, 0);
        vm.prank(buyer);
        target.buy{value: 1 ether}();
        assertEq(seller.balance, 1 ether);
        assertEq(buyer.balance, 0);
        assertEq(target.tickets(buyer), 1);
        assertEq(address(target).balance, 0);
    }
}
