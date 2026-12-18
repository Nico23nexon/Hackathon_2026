// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {FairEscrow} from "../src/Target.sol";

contract ReleaseOrRefundPropertyTest is Harness {
    FairEscrow internal target;
    address internal payer = makeAddr("payer");
    address internal payee = makeAddr("payee");

    function setUp() public {
        target = FairEscrow(payable(deployTarget(type(FairEscrow).creationCode, abi.encodeCall(FairEscrow.initialize, ()))));
    }

    function test_releasePaysPayeeOnce() public {
        vm.deal(payer, 3 ether);
        vm.deal(payee, 0);
        vm.prank(payer);
        uint256 id = target.open{value: 3 ether}(payee);
        vm.prank(payer);
        target.release(id);
        vm.prank(payer);
        try target.refund(id) {} catch {}
        assertEq(payee.balance, 3 ether);
        assertEq(payer.balance, 0);
        assertEq(address(target).balance, 0);
    }
}
