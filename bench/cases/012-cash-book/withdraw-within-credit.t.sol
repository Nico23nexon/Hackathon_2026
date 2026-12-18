// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {CashBook} from "../src/Target.sol";

contract WithdrawWithinCreditPropertyTest is Harness {
    CashBook internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        target = CashBook(
            payable(deployTarget(type(CashBook).creationCode, abi.encodeCall(CashBook.initialize, ())))
        );
    }

    function test_userNeverReceivesMoreThanDeposited() public {
        uint256 aliceStart = 1 ether;
        uint256 bobStart = 5 ether;
        vm.deal(alice, aliceStart);
        vm.deal(bob, bobStart);

        vm.prank(bob);
        target.deposit{value: bobStart}();
        vm.prank(alice);
        target.deposit{value: aliceStart}();

        vm.prank(alice);
        try target.withdraw(3 ether) {} catch {}

        assertLe(alice.balance, aliceStart);
        assertEq(target.balances(bob), bobStart);
        assertGe(address(target).balance, bobStart);
    }
}
