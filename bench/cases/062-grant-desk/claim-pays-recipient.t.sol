// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {GrantDesk} from "../src/Target.sol";

contract ClaimPaysRecipientPropertyTest is Harness {
    GrantDesk internal target;
    address internal poster = makeAddr("poster");
    address internal recipient = makeAddr("recipient");

    function setUp() public {
        target = GrantDesk(payable(deployTarget(type(GrantDesk).creationCode, abi.encodeCall(GrantDesk.initialize, ()))));
    }

    function test_claimPaysTheRecipient() public {
        vm.deal(poster, 2 ether);
        vm.deal(recipient, 0);
        vm.prank(poster);
        target.post{value: 2 ether}(recipient);
        vm.prank(poster);
        try target.claim() {} catch {}
        vm.prank(recipient);
        try target.claim() {} catch {}
        assertEq(recipient.balance, 2 ether);
        assertEq(poster.balance, 0);
        assertEq(address(target).balance, 0);
    }
}
