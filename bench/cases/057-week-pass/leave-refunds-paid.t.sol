// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {WeekPass} from "../src/Target.sol";

contract LeaveRefundsPaidPropertyTest is Harness {
    WeekPass internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        target = WeekPass(payable(deployTarget(type(WeekPass).creationCode, abi.encodeCall(WeekPass.initialize, (2 ether)))));
    }

    function test_leaveRefundsOnlyAmountPaid() public {
        vm.deal(alice, 2 ether);
        vm.deal(bob, 2 ether);
        vm.prank(bob);
        target.join{value: 2 ether}();
        vm.prank(alice);
        target.join{value: 2 ether}();
        vm.prank(alice);
        target.leave();
        assertLe(alice.balance, 2 ether);
        assertGe(address(target).balance, 2 ether);
    }
}
