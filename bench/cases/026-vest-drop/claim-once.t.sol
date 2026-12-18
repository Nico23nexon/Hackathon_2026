// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {VestDrop} from "../src/Target.sol";

contract ClaimOncePropertyTest is Harness {
    VestDrop internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        target = VestDrop(payable(deployTarget(type(VestDrop).creationCode, abi.encodeCall(VestDrop.initialize, ()))));
    }

    function test_claimPaysVestedAmountOnce() public {
        vm.deal(alice, 2 ether);
        vm.deal(bob, 6 ether);
        vm.prank(bob);
        target.grant{value: 6 ether}();
        vm.prank(alice);
        target.grant{value: 2 ether}();
        vm.prank(alice);
        target.claim();
        vm.prank(alice);
        try target.claim() {} catch {}
        assertLe(alice.balance, 2 ether);
        assertEq(target.vested(bob), 6 ether);
        assertGe(address(target).balance, 6 ether);
    }
}
