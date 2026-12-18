// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {RainSplit} from "../src/Target.sol";

contract SplitPaysSharesPropertyTest is Harness {
    RainSplit internal target;
    address internal major = makeAddr("major");
    address internal minor = makeAddr("minor");
    address internal payer = makeAddr("payer");

    function setUp() public {
        target = RainSplit(
            payable(
                deployTarget(
                    type(RainSplit).creationCode,
                    abi.encodeCall(RainSplit.initialize, (major, minor))
                )
            )
        );
    }

    function test_splitPaysThreeToOne() public {
        vm.deal(payer, 4 ether);
        vm.deal(major, 0);
        vm.deal(minor, 0);
        vm.prank(payer);
        target.split{value: 4 ether}();
        assertEq(major.balance, 3 ether);
        assertEq(minor.balance, 1 ether);
        assertEq(address(target).balance, 0);
    }
}
