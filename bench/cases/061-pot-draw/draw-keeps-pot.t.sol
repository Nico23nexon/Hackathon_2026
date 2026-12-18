// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {PotDraw} from "../src/Target.sol";

contract DrawKeepsPotPropertyTest is Harness {
    PotDraw internal target;
    address internal alice = makeAddr("alice");
    address internal stranger = makeAddr("stranger");

    function setUp() public {
        target = PotDraw(payable(deployTarget(type(PotDraw).creationCode, abi.encodeCall(PotDraw.initialize, ()))));
    }

    function test_strangerCannotDrawPot() public {
        vm.deal(alice, 2 ether);
        vm.prank(alice);
        target.enter{value: 2 ether}();
        vm.deal(stranger, 0);
        vm.prank(stranger);
        try target.draw() {} catch {}
        assertEq(stranger.balance, 0);
        assertEq(address(target).balance, 2 ether);
    }
}
