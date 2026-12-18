// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {YearPass} from "../src/Target.sol";

contract LeaveReturnsDuesPropertyTest is Harness {
    YearPass internal target;
    address internal host = makeAddr("host");
    address internal member = makeAddr("member");

    function setUp() public {
        target = YearPass(payable(deployTarget(type(YearPass).creationCode, abi.encodeCall(YearPass.initialize, (host, 3 ether)))));
    }

    function test_leaveReturnsPaymentToMember() public {
        vm.deal(member, 3 ether);
        vm.deal(host, 0);
        vm.prank(member);
        target.join{value: 3 ether}();
        vm.prank(member);
        target.leave();
        assertEq(member.balance, 3 ether);
        assertEq(host.balance, 0);
        assertEq(address(target).balance, 0);
    }
}
