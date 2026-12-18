// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {CreditVault} from "../src/Target.sol";

contract DepositAddsCreditPropertyTest is Harness {
    CreditVault internal target;
    address internal alice = makeAddr("alice");

    function setUp() public {
        target = CreditVault(
            payable(deployTarget(type(CreditVault).creationCode, abi.encodeCall(CreditVault.initialize, ())))
        );
    }

    function test_secondDepositAddsToCredit() public {
        vm.deal(alice, 2 ether);
        vm.startPrank(alice);
        target.deposit{value: 1 ether}();
        target.deposit{value: 1 ether}();
        vm.stopPrank();

        assertEq(target.credits(alice), 2 ether);
        assertEq(address(target).balance, 2 ether);
    }
}
