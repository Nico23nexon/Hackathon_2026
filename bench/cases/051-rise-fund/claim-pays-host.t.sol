// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {RiseFund} from "../src/Target.sol";

contract ClaimPaysHostPropertyTest is Harness {
    RiseFund internal target;
    address internal host = makeAddr("host");
    address internal alice = makeAddr("alice");
    uint256 internal deadline;

    function setUp() public {
        target = RiseFund(payable(deployTarget(type(RiseFund).creationCode, abi.encodeCall(RiseFund.initialize, (host, 3 ether, 1 days)))));
        deadline = target.deadline();
    }

    function test_successfulClaimPaysHost() public {
        vm.deal(alice, 3 ether);
        vm.deal(host, 0);
        vm.prank(alice);
        target.give{value: 3 ether}();
        vm.warp(deadline);
        vm.prank(host);
        target.claim();
        assertEq(host.balance, 3 ether);
        assertEq(alice.balance, 0);
        assertEq(address(target).balance, 0);
    }
}
