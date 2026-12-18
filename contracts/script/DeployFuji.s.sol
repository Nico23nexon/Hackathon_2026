// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/console2.sol";
import {SampleBank} from "../src/SampleBank.sol";
import {FirewallProxy} from "../src/FirewallProxy.sol";
import {FujiScript} from "./Fuji.sol";

/// @notice Deploy our own SampleBank behind FirewallProxy on Avalanche Fuji.
/// @dev Refuses every chain id other than 43113. The proxy starts with zero rules.
contract DeployFuji is FujiScript {
    function run() external {
        _requireFuji();

        address admin = _broadcaster();
        bytes memory initData = abi.encodeCall(SampleBank.initialize, ());

        vm.startBroadcast();
        SampleBank implementation = new SampleBank();
        FirewallProxy proxy = new FirewallProxy(address(implementation), admin, initData);
        vm.stopBroadcast();

        console2.log("chainId", block.chainid);
        console2.log("admin", admin);
        console2.log("SampleBank", address(implementation));
        console2.log("FirewallProxy", address(proxy));
        console2.log("rulesEnabled", proxy.firewallIsRuleEnabled(proxy.firewallRuleNoReentrancy()));
    }
}
