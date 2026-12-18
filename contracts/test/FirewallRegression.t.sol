// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SampleBank} from "../src/SampleBank.sol";
import {FirewallProxy} from "../src/FirewallProxy.sol";
import {ReentrantActor, ISampleBank} from "./ReentrantActor.sol";

/// @dev Local init target used only to prove constructor delegatecall bubbling.
contract InitBomb {
    error Boom();

    function initialize() external pure {
        revert Boom();
    }
}

/// @dev Implementation that tries to skip the firewall by self-calling the
///      static view entry from a mutable forwarded call.
contract SelfCallStaticDelegate {
    uint256 public value;

    function initialize() external {}

    function skipRules(bytes calldata data) external {
        FirewallProxy(payable(address(this))).firewallStaticDelegate(data);
    }

    function setValue(uint256 newValue) external {
        value = newValue;
    }
}

/// @notice Local regression tests for SampleBank behind FirewallProxy.
contract FirewallRegressionTest is Test {
    uint256 internal constant HONEST_DEPOSIT = 10 ether;
    uint256 internal constant ACTOR_DEPOSIT = 1 ether;
    uint256 internal constant STARTING_BALANCE = HONEST_DEPOSIT + ACTOR_DEPOSIT;

    address internal admin = address(0xA11CE);
    address internal stranger = address(0xBEEF);
    address internal honest = address(0xD00D);

    SampleBank internal implementation;
    FirewallProxy internal unprotectedProxy;
    FirewallProxy internal protectedProxy;
    ISampleBank internal unprotectedBank;
    ISampleBank internal protectedBank;

    function setUp() public {
        vm.deal(address(this), 100 ether);

        implementation = new SampleBank();
        bytes memory initData = abi.encodeCall(SampleBank.initialize, ());

        unprotectedProxy = new FirewallProxy(address(implementation), admin, initData);
        unprotectedBank = ISampleBank(address(unprotectedProxy));
        _honestDeposit(unprotectedBank);

        protectedProxy = new FirewallProxy(address(implementation), admin, initData);
        uint8 ruleType = protectedProxy.firewallRuleNoReentrancy();
        vm.prank(admin);
        protectedProxy.firewallSetRuleEnabled(ruleType, true);
        protectedBank = ISampleBank(address(protectedProxy));
        _honestDeposit(protectedBank);
    }

    function test_sameSampleBankCodeAndStartingBalance() public {
        ReentrantActor unprotectedActor = _depositActor(address(unprotectedProxy), false);
        ReentrantActor protectedActor = _depositActor(address(protectedProxy), false);

        assertEq(unprotectedProxy.firewallImplementation(), address(implementation));
        assertEq(protectedProxy.firewallImplementation(), address(implementation));
        assertEq(address(unprotectedProxy).balance, STARTING_BALANCE);
        assertEq(address(protectedProxy).balance, STARTING_BALANCE);
        assertEq(unprotectedBank.totalAccounted(), STARTING_BALANCE);
        assertEq(protectedBank.totalAccounted(), STARTING_BALANCE);
        assertEq(unprotectedBank.balances(address(unprotectedActor)), ACTOR_DEPOSIT);
        assertEq(protectedBank.balances(address(protectedActor)), ACTOR_DEPOSIT);
        assertFalse(unprotectedProxy.firewallIsRuleEnabled(unprotectedProxy.firewallRuleNoReentrancy()));
        assertTrue(protectedProxy.firewallIsRuleEnabled(protectedProxy.firewallRuleNoReentrancy()));
    }

    function test_zeroRulesActorReceivesMoreThanDeposit() public {
        ReentrantActor unprotectedActor = _depositActor(address(unprotectedProxy), false);
        assertEq(address(unprotectedProxy).balance, STARTING_BALANCE);
        assertFalse(unprotectedProxy.firewallIsRuleEnabled(unprotectedProxy.firewallRuleNoReentrancy()));

        uint256 unprotectedBefore = address(unprotectedActor).balance;
        unprotectedActor.attack();
        uint256 unprotectedReceived = address(unprotectedActor).balance - unprotectedBefore;

        assertGt(unprotectedReceived, ACTOR_DEPOSIT);
        assertLt(address(unprotectedProxy).balance, unprotectedBank.balances(honest));

        ReentrantActor protectedActor = _depositActor(address(protectedProxy), false);
        uint256 protectedBefore = address(protectedActor).balance;
        vm.expectRevert(
            abi.encodeWithSelector(
                FirewallProxy.FirewallBlocked.selector, protectedProxy.firewallRuleNoReentrancy()
            )
        );
        protectedActor.attack();
        uint256 protectedReceived = address(protectedActor).balance - protectedBefore;

        assertEq(protectedReceived, 0);
        assertEq(address(protectedProxy).balance, STARTING_BALANCE);
        assertGe(address(protectedProxy).balance, protectedBank.totalAccounted());
    }

    function test_solvencyHoldsBehindProxy() public {
        ReentrantActor actor = _depositActor(address(protectedProxy), false);
        assertEq(address(protectedProxy).balance, STARTING_BALANCE);

        vm.expectRevert(
            abi.encodeWithSelector(
                FirewallProxy.FirewallBlocked.selector, protectedProxy.firewallRuleNoReentrancy()
            )
        );
        actor.attack();

        assertEq(address(actor).balance, 0);
        assertEq(address(protectedProxy).balance, STARTING_BALANCE);
        assertEq(protectedBank.totalAccounted(), STARTING_BALANCE);
        assertGe(address(protectedProxy).balance, protectedBank.totalAccounted());
    }

    function test_firewallBlockedBubblesFromNestedCall() public {
        ReentrantActor actor = _depositActor(address(protectedProxy), false);

        vm.expectRevert(abi.encodeWithSelector(FirewallProxy.FirewallBlocked.selector, uint8(0)));
        actor.attack();
    }

    function test_catchingActorReceivesNoMoreThanDeposit() public {
        ReentrantActor actor = _depositActor(address(protectedProxy), true);

        actor.attack();

        assertLe(address(actor).balance, ACTOR_DEPOSIT);
        assertEq(address(actor).balance, ACTOR_DEPOSIT);
        assertGe(address(protectedProxy).balance, protectedBank.totalAccounted());
    }

    function test_normalUsersCanDepositAndWithdrawOnUnprotectedProxy() public {
        _assertNormalUse(unprotectedBank);
    }

    function test_normalUsersCanDepositAndWithdrawBehindProxy() public {
        _assertNormalUse(protectedBank);
    }

    function test_constructorRunsInitDataSoNobodyInitializesFirst() public {
        assertTrue(SampleBank(payable(address(protectedProxy))).initialized());

        vm.prank(stranger);
        vm.expectRevert(SampleBank.AlreadyInitialized.selector);
        SampleBank(payable(address(protectedProxy))).initialize();
    }

    function test_constructorBubblesInitDataErrors() public {
        InitBomb bomb = new InitBomb();
        bytes memory initData = abi.encodeCall(InitBomb.initialize, ());
        vm.expectRevert(InitBomb.Boom.selector);
        new FirewallProxy(address(bomb), admin, initData);
    }

    function test_constructorSkipsEmptyInitData() public {
        FirewallProxy proxy = new FirewallProxy(address(implementation), admin, "");
        assertFalse(SampleBank(payable(address(proxy))).initialized());

        vm.prank(stranger);
        SampleBank(payable(address(proxy))).initialize();
        assertTrue(SampleBank(payable(address(proxy))).initialized());
    }

    function test_firewallStaticDelegateRevertsInMutableContext() public {
        SelfCallStaticDelegate impl = new SelfCallStaticDelegate();
        bytes memory initData = abi.encodeCall(SelfCallStaticDelegate.initialize, ());
        FirewallProxy proxy = new FirewallProxy(address(impl), admin, initData);

        bytes memory data = abi.encodeCall(SelfCallStaticDelegate.setValue, (1));
        vm.expectRevert(FirewallProxy.MutableStaticDelegate.selector);
        SelfCallStaticDelegate(payable(address(proxy))).skipRules(data);

        assertEq(SelfCallStaticDelegate(payable(address(proxy))).value(), 0);
    }

    function test_viewCallStillUsesStaticDelegate() public view {
        assertEq(protectedBank.balances(honest), HONEST_DEPOSIT);
    }

    function test_strangerCannotInitializeImplementation() public {
        vm.prank(stranger);
        vm.expectRevert(SampleBank.AlreadyInitialized.selector);
        implementation.initialize();
    }

    function test_strangerCannotChangeRules() public {
        uint8 ruleType = protectedProxy.firewallRuleNoReentrancy();
        vm.prank(stranger);
        vm.expectRevert(FirewallProxy.NotAdmin.selector);
        protectedProxy.firewallSetRuleEnabled(ruleType, false);
    }

    function test_strangerCannotChangeImplementation() public {
        SampleBank other = new SampleBank();
        vm.prank(stranger);
        vm.expectRevert(FirewallProxy.NotAdmin.selector);
        protectedProxy.firewallUpgradeTo(address(other));
    }

    function test_storageSlotsMatchComputedConstants() public view {
        bytes32 implementationSlot =
            bytes32(uint256(keccak256("eip1967.proxy.implementation")) - 1);
        bytes32 adminSlot = bytes32(uint256(keccak256("eip1967.proxy.admin")) - 1);
        bytes32 erc7201Slot = keccak256(
            abi.encode(uint256(keccak256("firewall.FirewallProxy")) - 1)
        ) & ~bytes32(uint256(0xff));

        assertEq(implementationSlot, protectedProxy.firewallImplementationSlot());
        assertEq(adminSlot, protectedProxy.firewallAdminSlot());
        assertEq(erc7201Slot, protectedProxy.firewallStorageSlot());
    }

    function _honestDeposit(ISampleBank bank) internal {
        vm.deal(honest, HONEST_DEPOSIT);
        vm.prank(honest);
        bank.deposit{value: HONEST_DEPOSIT}();
    }

    function _depositActor(address bank, bool catchInnerRevert) internal returns (ReentrantActor actor) {
        actor = new ReentrantActor(bank, catchInnerRevert);
        actor.depositFunds{value: ACTOR_DEPOSIT}();
    }

    function _assertNormalUse(ISampleBank bank) internal {
        address user = address(0xB0B);
        uint256 amount = 2 ether;
        vm.deal(user, amount);

        vm.prank(user);
        bank.deposit{value: amount}();
        assertEq(bank.balances(user), amount);

        uint256 before = user.balance;
        vm.prank(user);
        bank.withdraw();
        assertEq(user.balance, before + amount);
        assertEq(bank.balances(user), 0);
    }
}
