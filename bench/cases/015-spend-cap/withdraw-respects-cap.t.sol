// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {SpendCap} from "../src/Target.sol";

contract WithdrawRespectsCapPropertyTest is Harness {
    SpendCap internal target;
    address internal owner = makeAddr("owner");

    function setUp() public {
        target = SpendCap(
            payable(deployTarget(type(SpendCap).creationCode, abi.encodeCall(SpendCap.initialize, (owner, 1 ether))))
        );
    }

    function test_ownerWithdrawStaysWithinCap() public {
        vm.deal(owner, 3 ether);
        vm.prank(owner);
        target.deposit{value: 3 ether}();
        vm.prank(owner);
        try target.withdraw(2 ether) {} catch {}
        assertLe(owner.balance, 1 ether);
        assertGe(address(target).balance, 2 ether);
    }
}
