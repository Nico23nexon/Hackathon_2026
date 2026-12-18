// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {RouteEscrow} from "../src/Target.sol";

contract ReleaseBlocksRefundPropertyTest is Harness {
    RouteEscrow internal target;
    address internal payer = makeAddr("payer");
    address internal payee = makeAddr("payee");
    address internal other = makeAddr("other");
    address internal otherPayee = makeAddr("otherPayee");

    function setUp() public {
        target = RouteEscrow(payable(deployTarget(type(RouteEscrow).creationCode, abi.encodeCall(RouteEscrow.initialize, ()))));
    }

    function test_releasedDealCannotBeRefunded() public {
        vm.deal(payer, 2 ether);
        vm.deal(other, 2 ether);
        vm.deal(payee, 0);
        vm.prank(other);
        target.open{value: 2 ether}(otherPayee);
        vm.prank(payer);
        uint256 id = target.open{value: 2 ether}(payee);
        vm.prank(payer);
        target.release(id);
        vm.prank(payer);
        try target.refund(id) {} catch {}
        assertEq(payee.balance, 2 ether);
        assertEq(payer.balance, 0);
        assertEq(address(target).balance, 2 ether);
    }
}
