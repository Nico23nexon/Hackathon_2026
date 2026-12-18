// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {PoolBank} from "../src/Target.sol";

contract RepeatWithdrawPropertyTest is Harness {
    PoolBank internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        target = PoolBank(
            payable(deployTarget(type(PoolBank).creationCode, abi.encodeCall(PoolBank.initialize, ())))
        );
    }

    function test_userNeverReceivesMoreThanDeposited() public {
        uint256 aliceStart = 3 ether;
        uint256 bobStart = 7 ether;
        vm.deal(alice, aliceStart);
        vm.deal(bob, bobStart);

        vm.prank(bob);
        target.deposit{value: bobStart}();
        vm.prank(alice);
        target.deposit{value: aliceStart}();

        vm.prank(alice);
        target.withdrawAll();
        vm.prank(alice);
        try target.withdrawAll() {} catch {}

        assertLe(alice.balance, aliceStart);
        assertEq(target.balances(bob), bobStart);
        assertGe(address(target).balance, bobStart);
    }
}
