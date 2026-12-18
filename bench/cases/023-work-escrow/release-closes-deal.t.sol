// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {WorkEscrow} from "../src/Target.sol";

contract ReleaseClosesDealPropertyTest is Harness {
    WorkEscrow internal target;
    address internal payer = makeAddr("payer");
    address internal payee = makeAddr("payee");
    address internal other = makeAddr("other");
    address internal otherPayee = makeAddr("otherPayee");

    function setUp() public {
        target = WorkEscrow(
            payable(deployTarget(type(WorkEscrow).creationCode, abi.encodeCall(WorkEscrow.initialize, ())))
        );
    }

    function test_releasePaysOnceAndBlocksRefund() public {
        vm.deal(payer, 3 ether);
        vm.deal(other, 3 ether);
        vm.deal(payee, 0);
        vm.prank(other);
        target.open{value: 3 ether}(otherPayee);
        vm.prank(payer);
        uint256 id = target.open{value: 3 ether}(payee);
        vm.prank(payer);
        target.release(id);
        vm.prank(payer);
        try target.refund(id) {} catch {}
        assertEq(payee.balance, 3 ether);
        assertEq(payer.balance, 0);
        assertEq(address(target).balance, 3 ether);
    }
}
