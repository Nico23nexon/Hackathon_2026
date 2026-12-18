// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {DripBank} from "../src/Target.sol";

contract DripOncePropertyTest is Harness {
    DripBank internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        target = DripBank(payable(deployTarget(type(DripBank).creationCode, abi.encodeCall(DripBank.initialize, ()))));
    }

    function test_dripPaysCreditOnce() public {
        vm.deal(alice, 2 ether);
        vm.deal(bob, 6 ether);
        vm.prank(bob);
        target.deposit{value: 6 ether}();
        vm.prank(alice);
        target.deposit{value: 2 ether}();
        vm.prank(alice);
        target.drip();
        vm.prank(alice);
        try target.drip() {} catch {}
        assertLe(alice.balance, 2 ether);
        assertGe(address(target).balance, 6 ether);
    }
}
