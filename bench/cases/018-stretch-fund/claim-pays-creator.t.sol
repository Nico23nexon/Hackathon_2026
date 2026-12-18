// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {StretchFund} from "../src/Target.sol";

contract ClaimPaysCreatorPropertyTest is Harness {
    StretchFund internal target;
    address internal creator = makeAddr("creator");
    address internal alice = makeAddr("alice");
    uint256 internal deadline;

    function setUp() public {
        target = StretchFund(
            payable(
                deployTarget(
                    type(StretchFund).creationCode,
                    abi.encodeCall(StretchFund.initialize, (creator, 4 ether, 1 days))
                )
            )
        );
        deadline = target.deadline();
    }

    function test_successfulClaimPaysCreator() public {
        vm.deal(alice, 4 ether);
        vm.deal(creator, 0);
        vm.prank(alice);
        target.contribute{value: 4 ether}();
        vm.warp(deadline);
        vm.prank(creator);
        target.claim();
        assertEq(creator.balance, 4 ether);
        assertEq(alice.balance, 0);
        assertEq(address(target).balance, 0);
    }
}
