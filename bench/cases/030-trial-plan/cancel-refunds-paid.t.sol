// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {TrialPlan} from "../src/Target.sol";

contract CancelRefundsPaidPropertyTest is Harness {
    TrialPlan internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        target = TrialPlan(
            payable(deployTarget(type(TrialPlan).creationCode, abi.encodeCall(TrialPlan.initialize, (2 ether))))
        );
    }

    function test_cancelRefundsOnlyAmountPaid() public {
        vm.deal(alice, 2 ether);
        vm.deal(bob, 2 ether);
        vm.prank(bob);
        target.subscribe{value: 2 ether}();
        vm.prank(alice);
        target.subscribe{value: 2 ether}();
        vm.prank(alice);
        target.cancel();
        assertLe(alice.balance, 2 ether);
        assertGe(address(target).balance, 2 ether);
    }
}
