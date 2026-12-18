// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {FlashSale} from "../src/Target.sol";

contract SalePaysSellerPropertyTest is Harness {
    FlashSale internal target;
    address internal seller = makeAddr("seller");
    address internal buyer = makeAddr("buyer");

    function setUp() public {
        target = FlashSale(payable(deployTarget(type(FlashSale).creationCode, abi.encodeCall(FlashSale.initialize, (seller, 2 ether)))));
    }

    function test_buyPaysSeller() public {
        vm.deal(buyer, 2 ether);
        vm.deal(seller, 0);
        vm.prank(buyer);
        target.buy{value: 2 ether}();
        assertEq(seller.balance, 2 ether);
        assertEq(buyer.balance, 0);
    }
}
