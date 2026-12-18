// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {TipPool} from "../src/Target.sol";

contract WithdrawOwnTipsPropertyTest is Harness {
    TipPool internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        target = TipPool(payable(deployTarget(type(TipPool).creationCode, abi.encodeCall(TipPool.initialize, ()))));
    }

    function test_withdrawPaysOnlyOwnTips() public {
        vm.deal(alice, 1 ether);
        vm.deal(bob, 5 ether);
        vm.prank(bob);
        target.tip{value: 5 ether}();
        vm.prank(alice);
        target.tip{value: 1 ether}();
        vm.prank(alice);
        target.withdrawAll();
        assertLe(alice.balance, 1 ether);
        assertEq(target.tips(bob), 5 ether);
        assertGe(address(target).balance, 5 ether);
    }
}
