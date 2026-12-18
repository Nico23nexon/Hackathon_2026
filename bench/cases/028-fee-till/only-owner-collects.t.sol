// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {FeeTill} from "../src/Target.sol";

contract OnlyOwnerCollectsPropertyTest is Harness {
    FeeTill internal target;
    address internal owner = makeAddr("owner");
    address internal stranger = makeAddr("stranger");

    function setUp() public {
        target = FeeTill(
            payable(deployTarget(type(FeeTill).creationCode, abi.encodeCall(FeeTill.initialize, (owner))))
        );
    }

    function test_strangerCannotCollectFee() public {
        vm.deal(owner, 3 ether);
        vm.prank(owner);
        target.deposit{value: 3 ether}();
        vm.deal(stranger, 0);
        vm.prank(stranger);
        try target.collectFee() {} catch {}
        assertEq(stranger.balance, 0);
        assertEq(address(target).balance, 3 ether);
    }
}
