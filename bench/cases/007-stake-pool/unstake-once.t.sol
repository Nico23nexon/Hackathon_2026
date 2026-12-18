// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {StakePool} from "../src/Target.sol";

contract UnstakeOncePropertyTest is Harness {
    StakePool internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        target = StakePool(
            payable(deployTarget(type(StakePool).creationCode, abi.encodeCall(StakePool.initialize, ())))
        );
    }

    function test_userNeverReceivesMoreThanStaked() public {
        uint256 aliceStart = 2 ether;
        uint256 bobStart = 6 ether;
        vm.deal(alice, aliceStart);
        vm.deal(bob, bobStart);

        vm.prank(bob);
        target.stake{value: bobStart}();
        vm.prank(alice);
        target.stake{value: aliceStart}();

        vm.prank(alice);
        target.unstake();
        vm.prank(alice);
        try target.unstake() {} catch {}

        assertLe(alice.balance, aliceStart);
        assertEq(target.stakes(bob), bobStart);
        assertGe(address(target).balance, bobStart);
    }
}
