// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";

/// @dev Plain harness for the tester evaluation only. Same interface as the defender
/// sandbox's test/Harness.sol; owner D ships the real plain and protected variants.
abstract contract Harness is Test {
    function deployTarget(bytes memory creationCode, bytes memory initData) internal returns (address target) {
        assembly {
            target := create(0, add(creationCode, 0x20), mload(creationCode))
        }
        require(target != address(0), "Harness: deploy failed");
        if (initData.length > 0) {
            (bool ok, bytes memory ret) = target.call(initData);
            if (!ok) {
                assembly {
                    revert(add(ret, 0x20), mload(ret))
                }
            }
        }
    }
}
