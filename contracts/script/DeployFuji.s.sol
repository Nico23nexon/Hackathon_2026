// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/console2.sol";
import {SampleBank} from "../src/SampleBank.sol";
import {FirewallProxy} from "../src/FirewallProxy.sol";
import {DemoActor} from "../src/demo/DemoActor.sol";
import {FujiScript} from "./Fuji.sol";

/// @notice Deploy the reusable Fuji demo once: two SampleBank proxies and two DemoActors.
/// @dev Does not call DemoActor.run(). Admin is the keystore sender. The actor
///      owner is DEMO_OPERATOR_ADDRESS and must be a different account.
contract DeployFuji is FujiScript {
    uint256 internal constant BANK_DEPOSIT = 0.05 ether;
    uint256 internal constant OPERATOR_FUNDING = 0.1 ether;

    error OperatorIsAdmin();
    error OperatorFundingFailed();

    function run() external {
        _requireFuji();

        address admin = _broadcaster();
        address operator = vm.envAddress("DEMO_OPERATOR_ADDRESS");
        if (operator == address(0) || operator == admin) revert OperatorIsAdmin();

        bytes memory initData = abi.encodeCall(SampleBank.initialize, ());

        vm.startBroadcast();
        SampleBank implementation = new SampleBank();

        FirewallProxy zeroRulesProxy = new FirewallProxy(address(implementation), admin, initData);
        FirewallProxy protectedProxy = new FirewallProxy(address(implementation), admin, initData);
        uint8 noReentrancy = protectedProxy.firewallRuleNoReentrancy();
        protectedProxy.firewallSetRuleEnabled(noReentrancy, true);

        DemoActor zeroRulesActor = new DemoActor(address(zeroRulesProxy), operator);
        DemoActor protectedActor = new DemoActor(address(protectedProxy), operator);

        SampleBank(payable(address(zeroRulesProxy))).deposit{value: BANK_DEPOSIT}();
        SampleBank(payable(address(protectedProxy))).deposit{value: BANK_DEPOSIT}();

        (bool funded,) = operator.call{value: OPERATOR_FUNDING}("");
        if (!funded) revert OperatorFundingFailed();
        vm.stopBroadcast();

        console2.log("chainId", block.chainid);
        console2.log("admin", admin);
        console2.log("operator", operator);
        console2.log("implementation", address(implementation));
        console2.log("zeroRulesProxy", address(zeroRulesProxy));
        console2.log("protectedProxy", address(protectedProxy));
        console2.log("zeroRulesActor", address(zeroRulesActor));
        console2.log("protectedActor", address(protectedActor));
        console2.log("zeroRulesBankBalance", address(zeroRulesProxy).balance);
        console2.log("protectedBankBalance", address(protectedProxy).balance);
        console2.log(
            "protectedRuleEnabled",
            protectedProxy.firewallIsRuleEnabled(protectedProxy.firewallRuleNoReentrancy())
        );
        console2.log("abiSampleBank", "out/SampleBank.sol/SampleBank.json");
        console2.log("abiFirewallProxy", "out/FirewallProxy.sol/FirewallProxy.json");
        console2.log("abiDemoActor", "out/DemoActor.sol/DemoActor.json");
    }
}
