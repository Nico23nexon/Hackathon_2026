// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {LockStake} from "../src/Target.sol";

contract UnstakeAfterUnlockPropertyTest is Harness {
    LockStake internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    uint256 internal unlockTime;

    function setUp() public {
        unlockTime = block.timestamp + 1 days;
        target = LockStake(
            payable(deployTarget(type(LockStake).creationCode, abi.encodeCall(LockStake.initialize, (unlockTime))))
        );
    }

    function test_stakerReceivesOnlyOwnStakeAfterUnlock() public {
        vm.deal(alice, 2 ether);
        vm.deal(bob, 5 ether);
        vm.prank(bob);
        target.stake{value: 5 ether}();
        vm.prank(alice);
        target.stake{value: 2 ether}();
        vm.prank(alice);
        try target.unstake() {} catch {}
        assertEq(alice.balance, 0);
        vm.warp(unlockTime);
        vm.prank(alice);
        target.unstake();
        assertLe(alice.balance, 2 ether);
        assertEq(target.stakes(bob), 5 ether);
        assertEq(address(target).balance, 5 ether);
    }
}
