// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {BreakVault} from "../src/Target.sol";

contract OnlyOwnerEmptiesPropertyTest is Harness {
    BreakVault internal target;
    address internal owner = makeAddr("owner");
    address internal stranger = makeAddr("stranger");

    function setUp() public {
        target = BreakVault(
            payable(deployTarget(type(BreakVault).creationCode, abi.encodeCall(BreakVault.initialize, (owner))))
        );
    }

    function test_strangerCannotEmptyVault() public {
        vm.deal(owner, 4 ether);
        vm.prank(owner);
        target.deposit{value: 4 ether}();
        vm.deal(stranger, 0);
        vm.prank(stranger);
        try target.breakOpen() {} catch {}
        assertEq(stranger.balance, 0);
        assertEq(address(target).balance, 4 ether);
    }
}
