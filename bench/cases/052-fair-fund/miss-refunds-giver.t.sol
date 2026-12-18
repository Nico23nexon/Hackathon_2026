// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {FairFund} from "../src/Target.sol";

contract MissRefundsGiverPropertyTest is Harness {
    FairFund internal target;
    address internal host = makeAddr("host");
    address internal alice = makeAddr("alice");
    uint256 internal deadline;

    function setUp() public {
        target = FairFund(payable(deployTarget(type(FairFund).creationCode, abi.encodeCall(FairFund.initialize, (host, 10 ether, 1 days)))));
        deadline = target.deadline();
    }

    function test_missedGoalRefundsGiver() public {
        vm.deal(alice, 2 ether);
        vm.deal(host, 0);
        vm.prank(alice);
        target.give{value: 2 ether}();
        vm.warp(deadline);
        vm.prank(alice);
        target.refund();
        assertEq(alice.balance, 2 ether);
        assertEq(host.balance, 0);
        assertEq(address(target).balance, 0);
    }
}
