// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SampleBank} from "../src/SampleBank.sol";
import {FirewallProxy} from "../src/FirewallProxy.sol";
import {DemoActor} from "../src/demo/DemoActor.sol";

/// @notice Local demo loop for our own SampleBank proxies.
contract DemoActorTest is Test {
    uint256 internal constant BANK_DEPOSIT = 0.05 ether;
    uint256 internal constant RUN_VALUE = 0.01 ether;

    address internal admin = address(0xA11CE);
    address internal operator = address(0x0B0E);
    address internal stranger = address(0xBEEF);

    SampleBank internal implementation;
    FirewallProxy internal zeroRulesProxy;
    FirewallProxy internal protectedProxy;
    DemoActor internal zeroRulesActor;
    DemoActor internal protectedActor;

    function setUp() public {
        implementation = new SampleBank();
        bytes memory initData = abi.encodeCall(SampleBank.initialize, ());

        zeroRulesProxy = new FirewallProxy(address(implementation), admin, initData);
        protectedProxy = new FirewallProxy(address(implementation), admin, initData);

        uint8 ruleType = protectedProxy.firewallRuleNoReentrancy();
        vm.prank(admin);
        protectedProxy.firewallSetRuleEnabled(ruleType, true);

        zeroRulesActor = new DemoActor(address(zeroRulesProxy), operator);
        protectedActor = new DemoActor(address(protectedProxy), operator);

        vm.deal(admin, BANK_DEPOSIT * 2);
        vm.prank(admin);
        SampleBank(payable(address(zeroRulesProxy))).deposit{value: BANK_DEPOSIT}();
        vm.prank(admin);
        SampleBank(payable(address(protectedProxy))).deposit{value: BANK_DEPOSIT}();

        vm.deal(operator, 1 ether);
        vm.deal(stranger, 1 ether);
    }

    function test_runResetRunThreeTimesLosesOnlyOperatorGas() public {
        uint256 operatorStart = operator.balance;

        for (uint256 i = 0; i < 3; ++i) {
            _runUnprotected();
            _runProtectedExpectBlocked();
            _resetUnprotected();

            assertEq(address(protectedProxy).balance, BANK_DEPOSIT);
            assertEq(SampleBank(payable(address(protectedProxy))).totalAccounted(), BANK_DEPOSIT);
            assertEq(address(protectedActor).balance, 0);
            assertEq(address(zeroRulesActor).balance, 0);
            assertEq(address(zeroRulesProxy).balance, BANK_DEPOSIT);
        }

        // Foundry does not charge gas to the operator, so the only allowed
        // difference is zero. A live chain would subtract gas only.
        assertEq(operator.balance, operatorStart);
        assertEq(address(protectedProxy).balance, BANK_DEPOSIT);
    }

    function test_strangerCannotCallRun() public {
        vm.prank(stranger);
        vm.expectRevert(DemoActor.NotOwner.selector);
        zeroRulesActor.run{value: RUN_VALUE}();

        vm.prank(stranger);
        vm.expectRevert(DemoActor.NotOwner.selector);
        protectedActor.run{value: RUN_VALUE}();

        assertEq(address(zeroRulesProxy).balance, BANK_DEPOSIT);
        assertEq(address(protectedProxy).balance, BANK_DEPOSIT);
    }

    function _runUnprotected() private {
        uint256 before = operator.balance;
        vm.prank(operator);
        zeroRulesActor.run{value: RUN_VALUE}();

        assertEq(address(zeroRulesActor).balance, 0);
        assertEq(address(zeroRulesProxy).balance, 0);
        assertGt(operator.balance, before);
    }

    function _runProtectedExpectBlocked() private {
        uint256 operatorBefore = operator.balance;
        uint256 bankBefore = address(protectedProxy).balance;

        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(FirewallProxy.FirewallBlocked.selector, uint8(0)));
        protectedActor.run{value: RUN_VALUE}();

        assertEq(operator.balance, operatorBefore);
        assertEq(address(protectedProxy).balance, bankBefore);
        assertEq(address(protectedActor).balance, 0);
        assertEq(SampleBank(payable(address(protectedProxy))).balances(address(protectedActor)), 0);
    }

    function _resetUnprotected() private {
        vm.prank(operator);
        SampleBank(payable(address(zeroRulesProxy))).deposit{value: BANK_DEPOSIT}();
        assertEq(address(zeroRulesProxy).balance, BANK_DEPOSIT);
    }
}
