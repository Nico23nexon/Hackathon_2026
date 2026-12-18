// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {TimedLock} from "../src/Target.sol";

contract LockedDepositBoundPropertyTest is Harness {
    TimedLock internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    uint256 internal unlockTime;

    function setUp() public {
        unlockTime = block.timestamp + 1 days;
        target = TimedLock(
            payable(
                deployTarget(
                    type(TimedLock).creationCode,
                    abi.encodeCall(TimedLock.initialize, (unlockTime))
                )
            )
        );
    }

    function test_userNeverReceivesMoreThanDeposited() public {
        uint256 aliceStart = 2 ether;
        uint256 bobStart = 5 ether;
        vm.deal(alice, aliceStart);
        vm.deal(bob, bobStart);

        vm.prank(bob);
        target.deposit{value: bobStart}();
        vm.prank(alice);
        target.deposit{value: aliceStart}();

        vm.prank(alice);
        try target.withdraw() {} catch {}
        assertEq(alice.balance, 0);
        assertEq(address(target).balance, aliceStart + bobStart);

        vm.warp(unlockTime);
        vm.prank(alice);
        target.withdraw();

        assertLe(alice.balance, aliceStart);
        assertEq(target.balances(bob), bobStart);
        assertEq(address(target).balance, bobStart);
    }
}
