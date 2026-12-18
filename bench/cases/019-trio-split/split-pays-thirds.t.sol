// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {TrioSplit} from "../src/Target.sol";

contract SplitPaysThirdsPropertyTest is Harness {
    TrioSplit internal target;
    address internal first = makeAddr("first");
    address internal second = makeAddr("second");
    address internal third = makeAddr("third");
    address internal payer = makeAddr("payer");

    function setUp() public {
        target = TrioSplit(
            payable(
                deployTarget(
                    type(TrioSplit).creationCode,
                    abi.encodeCall(TrioSplit.initialize, (first, second, third))
                )
            )
        );
    }

    function test_splitPaysEachRecipientOneThird() public {
        vm.deal(payer, 6 ether);
        vm.deal(first, 0);
        vm.deal(second, 0);
        vm.deal(third, 0);
        vm.prank(payer);
        target.split{value: 6 ether}();
        assertEq(first.balance, 2 ether);
        assertEq(second.balance, 2 ether);
        assertEq(third.balance, 2 ether);
        assertEq(address(target).balance, 0);
    }
}
