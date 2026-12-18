// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {MirrorVault} from "../src/Target.sol";

contract DepositsAccumulatePropertyTest is Harness {
    MirrorVault internal target;
    address internal alice = makeAddr("alice");

    function setUp() public {
        target = MirrorVault(payable(deployTarget(type(MirrorVault).creationCode, abi.encodeCall(MirrorVault.initialize, ()))));
    }

    function test_twoDepositsAddTogether() public {
        vm.deal(alice, 3 ether);
        vm.startPrank(alice);
        target.deposit{value: 1 ether}();
        target.deposit{value: 2 ether}();
        vm.stopPrank();
        assertEq(target.credits(alice), 3 ether);
        assertEq(address(target).balance, 3 ether);
    }
}
