// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {QuadSplit} from "../src/Target.sol";

contract SplitPaysQuartersPropertyTest is Harness {
    QuadSplit internal target;
    address internal a = makeAddr("a");
    address internal b = makeAddr("b");
    address internal c = makeAddr("c");
    address internal d = makeAddr("d");
    address internal payer = makeAddr("payer");

    function setUp() public {
        target = QuadSplit(payable(deployTarget(type(QuadSplit).creationCode, abi.encodeCall(QuadSplit.initialize, (a, b, c, d)))));
    }

    function test_splitPaysEachQuarter() public {
        vm.deal(payer, 4 ether);
        vm.deal(a, 0); vm.deal(b, 0); vm.deal(c, 0); vm.deal(d, 0);
        vm.prank(payer);
        target.split{value: 4 ether}();
        assertEq(a.balance, 1 ether);
        assertEq(b.balance, 1 ether);
        assertEq(c.balance, 1 ether);
        assertEq(d.balance, 1 ether);
        assertEq(address(target).balance, 0);
    }
}
