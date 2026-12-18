// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {MonthPass} from "../src/Target.sol";

contract CancelReturnsPaymentPropertyTest is Harness {
    MonthPass internal target;
    address internal merchant = makeAddr("merchant");
    address internal subscriber = makeAddr("subscriber");

    function setUp() public {
        target = MonthPass(
            payable(
                deployTarget(
                    type(MonthPass).creationCode,
                    abi.encodeCall(MonthPass.initialize, (merchant, 3 ether))
                )
            )
        );
    }

    function test_cancelReturnsPaymentToSubscriber() public {
        vm.deal(subscriber, 3 ether);
        vm.deal(merchant, 0);
        vm.prank(subscriber);
        target.subscribe{value: 3 ether}();
        vm.prank(subscriber);
        target.cancel();
        assertEq(subscriber.balance, 3 ether);
        assertEq(merchant.balance, 0);
        assertEq(address(target).balance, 0);
    }
}
