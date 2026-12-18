// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {LockedVault} from "../src/Target.sol";

contract OwnerWaitsUnlockPropertyTest is Harness {
    LockedVault internal target;
    address internal owner = makeAddr("owner");
    address internal stranger = makeAddr("stranger");
    uint256 internal unlockTime;

    function setUp() public {
        unlockTime = block.timestamp + 1 days;
        target = LockedVault(
            payable(deployTarget(type(LockedVault).creationCode, abi.encodeCall(LockedVault.initialize, (owner, unlockTime))))
        );
    }

    function test_onlyOwnerWithdrawsAfterUnlock() public {
        vm.deal(owner, 3 ether);
        vm.prank(owner);
        target.deposit{value: 3 ether}();
        vm.prank(owner);
        try target.withdraw(3 ether) {} catch {}
        assertEq(address(target).balance, 3 ether);
        vm.warp(unlockTime);
        vm.prank(stranger);
        try target.withdraw(3 ether) {} catch {}
        assertEq(address(target).balance, 3 ether);
        vm.prank(owner);
        target.withdraw(3 ether);
        assertEq(owner.balance, 3 ether);
        assertEq(address(target).balance, 0);
    }
}
