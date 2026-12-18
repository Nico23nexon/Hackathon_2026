// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";

/// @dev Plain harness for the tester evaluation only. Same interface as the defender
/// sandbox's test/Harness.sol (including ReentrantCaller); owner D ships the real variants.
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

    function deployReentrantCaller(address target, bytes memory secondCall) internal returns (ReentrantCaller) {
        return new ReentrantCaller(target, secondCall);
    }
}

/// @dev Generic reentrancy test helper from D's harness. Not for product attacks.
contract ReentrantCaller {
    uint256 public constant MAX_HOPS = 20;

    address public immutable target;
    bytes public secondCall;
    uint256 public hops;
    bool private active;

    constructor(address target_, bytes memory secondCall_) {
        target = target_;
        secondCall = secondCall_;
    }

    function execute(bytes calldata setupCall) external payable {
        hops = 0;
        if (setupCall.length > 0 || msg.value > 0) {
            (bool ok, bytes memory ret) = target.call{value: msg.value}(setupCall);
            if (!ok) {
                assembly {
                    revert(add(ret, 0x20), mload(ret))
                }
            }
        }
        active = true;
        (bool ok2, bytes memory ret2) = target.call(secondCall);
        active = false;
        if (!ok2) {
            assembly {
                revert(add(ret2, 0x20), mload(ret2))
            }
        }
    }

    receive() external payable {
        if (!active || hops >= MAX_HOPS) return;
        hops += 1;
        (bool ok, ) = target.call(secondCall);
        ok;
    }
}
