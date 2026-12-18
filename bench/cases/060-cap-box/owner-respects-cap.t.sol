// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {CapBox} from "../src/Target.sol";

contract OwnerRespectsCapPropertyTest is Harness {
    CapBox internal target;
    address internal owner = makeAddr("owner");

    function setUp() public {
        target = CapBox(payable(deployTarget(type(CapBox).creationCode, abi.encodeCall(CapBox.initialize, (owner, 1 ether)))));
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
