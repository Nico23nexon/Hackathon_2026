// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {GoalFund} from "../src/Target.sol";

contract RefundPaysContributorPropertyTest is Harness {
    GoalFund internal target;
    address internal creator = makeAddr("creator");
    address internal alice = makeAddr("alice");
    uint256 internal deadline;

    function setUp() public {
        target = GoalFund(
            payable(
                deployTarget(
                    type(GoalFund).creationCode,
                    abi.encodeCall(GoalFund.initialize, (creator, 10 ether, 1 days))
                )
            )
        );
        deadline = target.deadline();
    }

    function test_missedGoalRefundsContributor() public {
        vm.deal(alice, 3 ether);
        vm.deal(creator, 0);

        vm.prank(alice);
        target.contribute{value: 3 ether}();

        vm.warp(deadline);
        vm.prank(alice);
        target.refund();

        assertEq(alice.balance, 3 ether);
        assertEq(creator.balance, 0);
        assertEq(address(target).balance, 0);
    }
}
