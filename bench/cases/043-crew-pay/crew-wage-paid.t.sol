// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {CrewPay} from "../src/Target.sol";

contract CrewWagePaidPropertyTest is Harness {
    CrewPay internal target;
    address internal boss = makeAddr("boss");
    address internal worker = makeAddr("worker");

    function setUp() public {
        target = CrewPay(payable(deployTarget(type(CrewPay).creationCode, abi.encodeCall(CrewPay.initialize, (boss)))));
    }

    function test_paySendsWageToWorker() public {
        vm.deal(boss, 4 ether);
        vm.deal(worker, 0);
        vm.startPrank(boss);
        target.fund{value: 4 ether}();
        target.setWage(worker, 1 ether);
        target.pay(worker);
        vm.stopPrank();
        assertEq(worker.balance, 1 ether);
        assertEq(address(target).balance, 3 ether);
    }
}
