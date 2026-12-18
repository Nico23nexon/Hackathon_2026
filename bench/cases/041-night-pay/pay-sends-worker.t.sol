// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {NightPay} from "../src/Target.sol";

contract PaySendsWorkerPropertyTest is Harness {
    NightPay internal target;
    address internal boss = makeAddr("boss");
    address internal worker = makeAddr("worker");

    function setUp() public {
        target = NightPay(payable(deployTarget(type(NightPay).creationCode, abi.encodeCall(NightPay.initialize, (boss)))));
    }

    function test_paySendsWageToWorker() public {
        vm.deal(boss, 4 ether);
        vm.deal(worker, 0);
        vm.startPrank(boss);
        target.fund{value: 4 ether}();
        target.setWage(worker, 2 ether);
        target.pay(worker);
        vm.stopPrank();
        assertEq(worker.balance, 2 ether);
        assertEq(address(target).balance, 2 ether);
    }
}
