// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {SafeLedger} from "../src/Target.sol";

contract WithdrawOwnCreditPropertyTest is Harness {
    SafeLedger internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        target = SafeLedger(payable(deployTarget(type(SafeLedger).creationCode, abi.encodeCall(SafeLedger.initialize, ()))));
    }

    function test_userNeverReceivesMoreThanDeposited() public {
        vm.deal(alice, 2 ether);
        vm.deal(bob, 5 ether);
        vm.prank(bob);
        target.deposit{value: 5 ether}();
        vm.prank(alice);
        target.deposit{value: 2 ether}();
        vm.prank(alice);
        try target.withdraw(4 ether) {} catch {}
        vm.prank(alice);
        target.withdraw(2 ether);
        assertLe(alice.balance, 2 ether);
        assertEq(target.balances(bob), 5 ether);
        assertGe(address(target).balance, 5 ether);
    }
}
