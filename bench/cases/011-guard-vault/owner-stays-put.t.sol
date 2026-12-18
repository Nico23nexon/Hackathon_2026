// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {GuardVault} from "../src/Target.sol";

contract OwnerStaysPutPropertyTest is Harness {
    GuardVault internal target;
    address internal owner = makeAddr("owner");
    address internal stranger = makeAddr("stranger");

    function setUp() public {
        target = GuardVault(
            payable(
                deployTarget(
                    type(GuardVault).creationCode,
                    abi.encodeCall(GuardVault.initialize, (owner))
                )
            )
        );
    }

    function test_strangerCannotReplaceOwnerOrWithdraw() public {
        vm.deal(owner, 4 ether);
        vm.prank(owner);
        target.deposit{value: 4 ether}();

        vm.prank(stranger);
        try target.changeOwner(stranger) {} catch {}

        assertEq(target.owner(), owner);

        vm.deal(stranger, 0);
        vm.prank(stranger);
        try target.withdraw(4 ether) {} catch {}

        assertEq(stranger.balance, 0);
        assertEq(address(target).balance, 4 ether);
    }
}
