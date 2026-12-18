// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {RewardPit} from "../src/Target.sol";

contract ClaimShareOncePropertyTest is Harness {
    RewardPit internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        target = RewardPit(payable(deployTarget(type(RewardPit).creationCode, abi.encodeCall(RewardPit.initialize, ()))));
    }

    function test_claimPaysShareOnce() public {
        vm.deal(alice, 1 ether);
        vm.deal(bob, 4 ether);
        vm.prank(bob);
        target.enter{value: 4 ether}();
        vm.prank(alice);
        target.enter{value: 1 ether}();
        vm.prank(alice);
        target.claim();
        vm.prank(alice);
        try target.claim() {} catch {}
        assertLe(alice.balance, 1 ether);
        assertGe(address(target).balance, 4 ether);
    }
}
