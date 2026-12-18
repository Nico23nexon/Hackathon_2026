// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {TradeEscrow} from "../src/Target.sol";

contract ReleasePaysPayeePropertyTest is Harness {
    TradeEscrow internal target;
    address internal payer = makeAddr("payer");
    address internal payee = makeAddr("payee");

    function setUp() public {
        target = TradeEscrow(
            payable(deployTarget(type(TradeEscrow).creationCode, abi.encodeCall(TradeEscrow.initialize, ())))
        );
    }

    function test_releasePaysThePayee() public {
        uint256 price = 4 ether;
        vm.deal(payer, price);
        vm.deal(payee, 0);

        vm.prank(payer);
        uint256 id = target.open{value: price}(payee);

        vm.prank(payer);
        target.release(id);

        assertEq(payee.balance, price);
        assertEq(payer.balance, 0);
        assertEq(address(target).balance, 0);
    }
}
