// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {GateBooth} from "../src/Target.sol";

contract BuyForwardsPaymentPropertyTest is Harness {
    GateBooth internal target;
    address internal seller = makeAddr("seller");
    address internal buyer = makeAddr("buyer");

    function setUp() public {
        target = GateBooth(payable(deployTarget(type(GateBooth).creationCode, abi.encodeCall(GateBooth.initialize, (seller, 1 ether)))));
    }

    function test_buyPaysSeller() public {
        vm.deal(buyer, 1 ether);
        vm.deal(seller, 0);
        vm.prank(buyer);
        target.buy{value: 1 ether}();
        assertEq(seller.balance, 1 ether);
        assertEq(target.tickets(buyer), 1);
        assertEq(address(target).balance, 0);
    }
}
