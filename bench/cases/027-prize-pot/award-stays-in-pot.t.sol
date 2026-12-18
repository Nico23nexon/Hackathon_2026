// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {PrizePot} from "../src/Target.sol";

contract AwardStaysInPotPropertyTest is Harness {
    PrizePot internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal stranger = makeAddr("stranger");

    function setUp() public {
        target = PrizePot(payable(deployTarget(type(PrizePot).creationCode, abi.encodeCall(PrizePot.initialize, ()))));
    }

    function test_strangerCannotTakePot() public {
        vm.deal(alice, 1 ether);
        vm.deal(bob, 1 ether);
        vm.prank(alice);
        target.enter{value: 1 ether}();
        vm.prank(bob);
        target.enter{value: 1 ether}();
        vm.deal(stranger, 0);
        vm.prank(stranger);
        try target.award() {} catch {}
        assertEq(stranger.balance, 0);
        assertEq(address(target).balance, 2 ether);
    }
}
