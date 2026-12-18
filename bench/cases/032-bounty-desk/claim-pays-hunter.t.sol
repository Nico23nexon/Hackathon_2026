// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {BountyDesk} from "../src/Target.sol";

contract ClaimPaysHunterPropertyTest is Harness {
    BountyDesk internal target;
    address internal poster = makeAddr("poster");
    address internal hunter = makeAddr("hunter");

    function setUp() public {
        target = BountyDesk(
            payable(deployTarget(type(BountyDesk).creationCode, abi.encodeCall(BountyDesk.initialize, ())))
        );
    }

    function test_claimPaysTheHunter() public {
        vm.deal(poster, 2 ether);
        vm.deal(hunter, 0);
        vm.prank(poster);
        target.post{value: 2 ether}(hunter);
        vm.prank(poster);
        try target.claim() {} catch {}
        vm.prank(hunter);
        try target.claim() {} catch {}
        assertEq(hunter.balance, 2 ether);
        assertEq(poster.balance, 0);
        assertEq(address(target).balance, 0);
    }
}
