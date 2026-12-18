// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {SampleBank} from "../src/Target.sol";

contract NormalDepositWithdrawPropertyTest is Harness {
    SampleBank private bank;

    function setUp() public {
        address deployed = deployTarget(
            type(SampleBank).creationCode,
            abi.encodeCall(SampleBank.initialize, ())
        );
        bank = SampleBank(payable(deployed));
    }

    function testFuzz_depositAndWithdrawOwnFunds(uint256 amount) public {
        amount = bound(amount, 1, 10 ether);
        address bob = makeAddr("bob");
        vm.deal(bob, amount);

        vm.prank(bob);
        bank.deposit{value: amount}();
        assertEq(bank.balances(bob), amount);

        vm.prank(bob);
        bank.withdraw();

        assertEq(bob.balance, amount);
        assertEq(bank.balances(bob), 0);
    }
}
