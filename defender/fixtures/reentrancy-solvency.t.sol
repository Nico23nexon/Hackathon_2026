// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {ReentrantActor} from "./ReentrantActor.sol";
import {SampleBank} from "../src/Target.sol";

contract ReentrancySolvencyPropertyTest is Harness {
    SampleBank private bank;

    function setUp() public {
        address deployed = deployTarget(
            type(SampleBank).creationCode,
            abi.encodeCall(SampleBank.initialize, ())
        );
        bank = SampleBank(payable(deployed));

        address honest = makeAddr("honest");
        vm.deal(honest, 10 ether);
        vm.prank(honest);
        bank.deposit{value: 10 ether}();
    }

    function testFuzz_reentrantCallerNeverReceivesMoreThanDeposited(uint256 dep) public {
        dep = bound(dep, 0.1 ether, 2 ether);
        ReentrantActor actor = new ReentrantActor(address(bank), true);
        vm.deal(address(this), dep);
        actor.depositFunds{value: dep}();

        actor.attack();

        assertLe(address(actor).balance, dep);
        assertGe(address(bank).balance, bank.totalAccounted());
    }
}
