// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {BonusBook} from "../src/Target.sol";

contract OnlyBossSetsWagePropertyTest is Harness {
    BonusBook internal target;
    address internal boss = makeAddr("boss");
    address internal worker = makeAddr("worker");
    address internal stranger = makeAddr("stranger");

    function setUp() public {
        target = BonusBook(payable(deployTarget(type(BonusBook).creationCode, abi.encodeCall(BonusBook.initialize, (boss)))));
    }

    function test_strangerCannotSetWageThenBossPays() public {
        vm.deal(boss, 3 ether);
        vm.prank(boss);
        target.fund{value: 3 ether}();
        vm.prank(stranger);
        try target.setWage(stranger, 3 ether) {} catch {}
        assertEq(target.wages(stranger), 0);
        vm.prank(boss);
        try target.pay(stranger) {} catch {}
        assertEq(stranger.balance, 0);
        assertEq(address(target).balance, 3 ether);
    }
}
