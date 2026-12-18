// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {FoundationStub} from "../src/FoundationStub.sol";

/// @dev Honest foundation check. Does not claim firewall or product results.
contract FoundationStubTest is Test {
    function testLabelIsFoundationStub() public {
        FoundationStub stub = new FoundationStub();
        assertEq(stub.label(), "foundation-stub");
    }
}
