// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {CoinCell} from "../src/Target.sol";

contract WithdrawWithinDepositPropertyTest is Harness {
    CoinCell internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        target = CoinCell(payable(deployTarget(type(CoinCell).creationCode, abi.encodeCall(CoinCell.initialize, ()))));
    }

    function test_userNeverReceivesMoreThanDeposited() public {
        vm.deal(alice, 1 ether);
        vm.deal(bob, 5 ether);
        vm.prank(bob);
        target.deposit{value: 5 ether}();
        vm.prank(alice);
        target.deposit{value: 1 ether}();
        vm.prank(alice);
        try target.withdraw(3 ether) {} catch {}
        assertLe(alice.balance, 1 ether);
        assertEq(target.balances(bob), 5 ether);
        assertGe(address(target).balance, 5 ether);
    }
}
