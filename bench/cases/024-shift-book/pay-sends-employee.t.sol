// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {ShiftBook} from "../src/Target.sol";

contract PaySendsEmployeePropertyTest is Harness {
    ShiftBook internal target;
    address internal employer = makeAddr("employer");
    address internal employee = makeAddr("employee");

    function setUp() public {
        target = ShiftBook(
            payable(deployTarget(type(ShiftBook).creationCode, abi.encodeCall(ShiftBook.initialize, (employer))))
        );
    }

    function test_paySendsWageToEmployee() public {
        vm.deal(employer, 5 ether);
        vm.deal(employee, 0);
        vm.startPrank(employer);
        target.fund{value: 5 ether}();
        target.setWage(employee, 2 ether);
        target.pay(employee);
        vm.stopPrank();
        assertEq(employee.balance, 2 ether);
        assertEq(address(target).balance, 3 ether);
    }
}
