// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {DutchSale} from "../src/Target.sol";

contract BuyPaysSellerPropertyTest is Harness {
    DutchSale internal target;
    address internal seller = makeAddr("seller");
    address internal buyer = makeAddr("buyer");

    function setUp() public {
        target = DutchSale(
            payable(deployTarget(type(DutchSale).creationCode, abi.encodeCall(DutchSale.initialize, (seller, 2 ether))))
        );
    }

    function test_buyPaysTheSeller() public {
        vm.deal(buyer, 2 ether);
        vm.deal(seller, 0);
        vm.prank(buyer);
        target.buy{value: 2 ether}();
        assertEq(seller.balance, 2 ether);
        assertEq(buyer.balance, 0);
        assertEq(address(target).balance, 0);
    }
}
