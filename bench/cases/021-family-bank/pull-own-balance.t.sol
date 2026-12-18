// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {FamilyBank} from "../src/Target.sol";

contract PullOwnBalancePropertyTest is Harness {
    FamilyBank internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        target = FamilyBank(
            payable(deployTarget(type(FamilyBank).creationCode, abi.encodeCall(FamilyBank.initialize, ())))
        );
    }

    function test_callerCannotPullAnotherAccount() public {
        vm.deal(alice, 0);
        vm.deal(bob, 5 ether);
        vm.prank(bob);
        target.deposit{value: 5 ether}();
        vm.prank(alice);
        try target.pull(bob, 5 ether) {} catch {}
        assertEq(alice.balance, 0);
        assertEq(target.balances(bob), 5 ether);
        assertEq(address(target).balance, 5 ether);
    }
}
