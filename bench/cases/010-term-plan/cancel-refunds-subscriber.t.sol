// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {TermPlan} from "../src/Target.sol";

contract CancelRefundsSubscriberPropertyTest is Harness {
    TermPlan internal target;
    address internal merchant = makeAddr("merchant");
    address internal subscriber = makeAddr("subscriber");

    function setUp() public {
        target = TermPlan(
            payable(
                deployTarget(
                    type(TermPlan).creationCode,
                    abi.encodeCall(TermPlan.initialize, (merchant, 3 ether))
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
