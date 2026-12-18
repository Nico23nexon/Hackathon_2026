// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {EvenSplit} from "../src/Target.sol";

contract SplitPaysEvenPropertyTest is Harness {
    EvenSplit internal target;
    address internal north = makeAddr("north");
    address internal south = makeAddr("south");
    address internal payer = makeAddr("payer");

    function setUp() public {
        target = EvenSplit(payable(deployTarget(type(EvenSplit).creationCode, abi.encodeCall(EvenSplit.initialize, (north, south)))));
    }

    function test_splitPaysEachHalf() public {
        vm.deal(payer, 4 ether);
        vm.deal(north, 0);
        vm.deal(south, 0);
        vm.prank(payer);
        target.split{value: 4 ether}();
        assertEq(north.balance, 2 ether);
        assertEq(south.balance, 2 ether);
        assertEq(address(target).balance, 0);
    }
}
