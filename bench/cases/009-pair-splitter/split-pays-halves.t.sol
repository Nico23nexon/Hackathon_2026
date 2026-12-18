// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {PairSplitter} from "../src/Target.sol";

contract SplitPaysHalvesPropertyTest is Harness {
    PairSplitter internal target;
    address internal left = makeAddr("left");
    address internal right = makeAddr("right");
    address internal payer = makeAddr("payer");

    function setUp() public {
        target = PairSplitter(
            payable(
                deployTarget(
                    type(PairSplitter).creationCode,
                    abi.encodeCall(PairSplitter.initialize, (left, right))
                )
            )
        );
    }

    function test_splitPaysEachRecipientHalf() public {
        vm.deal(payer, 4 ether);
        vm.deal(left, 0);
        vm.deal(right, 0);

        vm.prank(payer);
        target.split{value: 4 ether}();

        assertEq(left.balance, 2 ether);
        assertEq(right.balance, 2 ether);
        assertEq(payer.balance, 0);
        assertEq(address(target).balance, 0);
    }
}
