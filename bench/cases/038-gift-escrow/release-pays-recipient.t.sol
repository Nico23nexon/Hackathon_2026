// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {GiftEscrow} from "../src/Target.sol";

contract ReleasePaysRecipientPropertyTest is Harness {
    GiftEscrow internal target;
    address internal payer = makeAddr("payer");
    address internal payee = makeAddr("payee");

    function setUp() public {
        target = GiftEscrow(payable(deployTarget(type(GiftEscrow).creationCode, abi.encodeCall(GiftEscrow.initialize, ()))));
    }

    function test_releasePaysPayee() public {
        vm.deal(payer, 2 ether);
        vm.deal(payee, 0);
        vm.prank(payer);
        uint256 id = target.open{value: 2 ether}(payee);
        vm.prank(payer);
        target.release(id);
        assertEq(payee.balance, 2 ether);
        assertEq(payer.balance, 0);
        assertEq(address(target).balance, 0);
    }
}
