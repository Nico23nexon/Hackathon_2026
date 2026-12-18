// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {OpenTill} from "../src/Target.sol";

contract OnlyOwnerWithdrawsPropertyTest is Harness {
    OpenTill internal target;
    address internal owner = makeAddr("owner");
    address internal stranger = makeAddr("stranger");

    function setUp() public {
        target = OpenTill(payable(deployTarget(type(OpenTill).creationCode, abi.encodeCall(OpenTill.initialize, (owner)))));
    }

    function test_strangerCannotWithdraw() public {
        vm.deal(owner, 3 ether);
        vm.prank(owner);
        target.deposit{value: 3 ether}();
        vm.deal(stranger, 0);
        vm.prank(stranger);
        try target.withdraw(3 ether) {} catch {}
        assertEq(stranger.balance, 0);
        assertEq(address(target).balance, 3 ether);
    }
}
