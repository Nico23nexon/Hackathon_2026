// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {FlexStake} from "../src/Target.sol";

contract FlexUnstakeOncePropertyTest is Harness {
    FlexStake internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        target = FlexStake(payable(deployTarget(type(FlexStake).creationCode, abi.encodeCall(FlexStake.initialize, ()))));
    }

    function test_unstakePaysOnce() public {
        vm.deal(alice, 2 ether);
        vm.deal(bob, 5 ether);
        vm.prank(bob);
        target.stake{value: 5 ether}();
        vm.prank(alice);
        target.stake{value: 2 ether}();
        vm.prank(alice);
        target.unstake();
        vm.prank(alice);
        try target.unstake() {} catch {}
        assertLe(alice.balance, 2 ether);
        assertGe(address(target).balance, 5 ether);
    }
}
