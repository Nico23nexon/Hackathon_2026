// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {ClubPass} from "../src/Target.sol";

contract LeaveRefundsMemberPropertyTest is Harness {
    ClubPass internal target;
    address internal host = makeAddr("host");
    address internal member = makeAddr("member");

    function setUp() public {
        target = ClubPass(payable(deployTarget(type(ClubPass).creationCode, abi.encodeCall(ClubPass.initialize, (host, 2 ether)))));
    }

    function test_leaveReturnsPaymentToMember() public {
        vm.deal(member, 2 ether);
        vm.deal(host, 0);
        vm.prank(member);
        target.join{value: 2 ether}();
        vm.prank(member);
        target.leave();
        assertEq(member.balance, 2 ether);
        assertEq(host.balance, 0);
        assertEq(address(target).balance, 0);
    }
}
