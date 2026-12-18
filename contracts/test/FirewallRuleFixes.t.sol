// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SampleBank} from "../src/SampleBank.sol";
import {FirewallProxy} from "../src/FirewallProxy.sol";
import {ISampleBank} from "./ReentrantActor.sol";

/// @dev Second account that deposits during another caller's withdraw callback.
///      MOCK local fixture only.
contract NestedDepositor {
    ISampleBank public immutable bank;

    constructor(address bank_) {
        bank = ISampleBank(bank_);
    }

    function depositForCallback() external payable {
        bank.deposit{value: msg.value}();
    }
}

/// @dev Withdraws, then a second account deposits in the receive callback.
///      MOCK local fixture only.
contract HiddenOutflowActor {
    ISampleBank public immutable bank;
    NestedDepositor public immutable nested;
    uint256 public nestedAmount;

    constructor(address bank_, NestedDepositor nested_) {
        bank = ISampleBank(bank_);
        nested = nested_;
    }

    function depositFunds() external payable {
        bank.deposit{value: msg.value}();
    }

    function attack(uint256 nestedAmount_) external payable {
        nestedAmount = nestedAmount_;
        bank.withdraw();
    }

    receive() external payable {
        uint256 amount = nestedAmount;
        nestedAmount = 0;
        if (amount == 0) return;
        nested.depositForCallback{value: amount}();
    }
}

/// @dev Makes two withdrawals below a per-call cap in one transaction.
///      MOCK local fixture only.
contract DoubleWithdrawer {
    ISampleBank public immutable bank;

    constructor(address bank_) {
        bank = ISampleBank(bank_);
    }

    function withdrawTwice(uint256 amount) external payable {
        bank.deposit{value: amount}();
        bank.withdraw();
        bank.deposit{value: amount}();
        bank.withdraw();
    }

    receive() external payable {}
}

/// @dev Withdraws 1 AVAX, then asks the next actor to withdraw during receive.
///      MOCK local fixture only.
contract NestedWithdrawer {
    ISampleBank public immutable bank;
    NestedWithdrawer public next;

    constructor(address bank_) {
        bank = ISampleBank(bank_);
    }

    function setNext(NestedWithdrawer next_) external {
        next = next_;
    }

    function depositFunds() external payable {
        bank.deposit{value: msg.value}();
    }

    function withdrawOnce() external {
        bank.withdraw();
    }

    receive() external payable {
        NestedWithdrawer nested = next;
        if (address(nested) != address(0)) {
            nested.withdrawOnce();
        }
    }
}

/// @notice Failing-first coverage for hidden outflow, per-transaction caps,
///         and multiple restricted selectors.
contract FirewallRuleFixesTest is Test {
    uint256 internal constant HONEST_DEPOSIT = 10 ether;
    uint256 internal constant ACTOR_DEPOSIT = 2 ether;
    uint256 internal constant NESTED_DEPOSIT = 2 ether;
    uint256 internal constant HALF_CAP = 1.5 ether;
    uint256 internal constant TX_CAP = 2 ether;

    address internal admin = address(0xA11CE);
    address internal honest = address(0xD00D);
    address internal user = address(0xB0B);

    SampleBank internal implementation;
    FirewallProxy internal proxy;
    ISampleBank internal bank;

    function setUp() public {
        vm.deal(address(this), 100 ether);
        implementation = new SampleBank();
        bytes memory initData = abi.encodeCall(SampleBank.initialize, ());
        proxy = new FirewallProxy(address(implementation), admin, initData);
        bank = ISampleBank(address(proxy));

        vm.deal(honest, HONEST_DEPOSIT);
        vm.prank(honest);
        bank.deposit{value: HONEST_DEPOSIT}();
    }

    function test_nestedDepositDoesNotHideCallerOutflow() public {
        uint8 ruleType = proxy.firewallRuleCallerOutflowLimit();
        vm.prank(admin);
        proxy.firewallSetRuleEnabled(ruleType, true);
        assertFalse(proxy.firewallIsRuleEnabled(proxy.firewallRuleNoReentrancy()));

        NestedDepositor nested = new NestedDepositor(address(proxy));
        HiddenOutflowActor actor = new HiddenOutflowActor(address(proxy), nested);
        actor.depositFunds{value: ACTOR_DEPOSIT}();

        vm.deal(address(actor), NESTED_DEPOSIT);
        actor.attack{value: NESTED_DEPOSIT}(NESTED_DEPOSIT);

        assertEq(proxy.firewallCallerWithdrawn(address(actor)), ACTOR_DEPOSIT);
        assertEq(proxy.firewallCallerDeposited(address(actor)), ACTOR_DEPOSIT);
        assertEq(bank.balances(address(nested)), NESTED_DEPOSIT);
    }

    function test_maxOutflowPerTxSumsWithdrawalsInOneTransaction() public {
        uint8 ruleType = proxy.firewallRuleMaxOutflowPerTx();
        vm.startPrank(admin);
        proxy.firewallSetMaxOutflowPerTx(TX_CAP);
        proxy.firewallSetRuleEnabled(ruleType, true);
        vm.stopPrank();

        DoubleWithdrawer actor = new DoubleWithdrawer(address(proxy));
        vm.deal(address(actor), HALF_CAP * 2);

        vm.expectRevert(
            abi.encodeWithSelector(FirewallProxy.FirewallBlocked.selector, uint8(1))
        );
        actor.withdrawTwice{value: HALF_CAP * 2}(HALF_CAP);
    }

    function test_twoRestrictedSelectorsAreBothEnforced() public {
        vm.prank(user);
        vm.deal(user, 2 ether);
        bank.deposit{value: 2 ether}();

        address[] memory allowed = new address[](1);
        allowed[0] = admin;
        uint8 ruleType = proxy.firewallRuleRestrictedFunction();
        vm.startPrank(admin);
        proxy.firewallSetRestrictedFunction(SampleBank.withdraw.selector, allowed);
        proxy.firewallSetRestrictedFunction(SampleBank.deposit.selector, allowed);
        proxy.firewallSetRuleEnabled(ruleType, true);
        vm.stopPrank();

        vm.prank(user);
        vm.expectRevert(
            abi.encodeWithSelector(FirewallProxy.FirewallBlocked.selector, uint8(4))
        );
        bank.withdraw();

        vm.deal(user, 1 ether);
        vm.prank(user);
        vm.expectRevert(
            abi.encodeWithSelector(FirewallProxy.FirewallBlocked.selector, uint8(4))
        );
        bank.deposit{value: 1 ether}();
    }

    function test_threeNestedWithdrawalsPassAtThreeAvaxCap() public {
        _enableTxCap(3 ether);
        NestedWithdrawer actor = _nestedWithdrawChain();
        actor.withdrawOnce();
        assertEq(bank.balances(address(actor)), 0);
    }

    function test_threeNestedWithdrawalsBlockBelowThreeAvaxCap() public {
        _enableTxCap(3 ether - 1);
        NestedWithdrawer actor = _nestedWithdrawChain();
        vm.expectRevert(
            abi.encodeWithSelector(FirewallProxy.FirewallBlocked.selector, uint8(1))
        );
        actor.withdrawOnce();
    }

    function _enableTxCap(uint256 maxWei) internal {
        uint8 ruleType = proxy.firewallRuleMaxOutflowPerTx();
        vm.startPrank(admin);
        proxy.firewallSetMaxOutflowPerTx(maxWei);
        proxy.firewallSetRuleEnabled(ruleType, true);
        vm.stopPrank();
        assertFalse(proxy.firewallIsRuleEnabled(proxy.firewallRuleNoReentrancy()));
    }

    function _nestedWithdrawChain() internal returns (NestedWithdrawer first) {
        NestedWithdrawer second = new NestedWithdrawer(address(proxy));
        NestedWithdrawer third = new NestedWithdrawer(address(proxy));
        first = new NestedWithdrawer(address(proxy));
        first.setNext(second);
        second.setNext(third);

        first.depositFunds{value: 1 ether}();
        second.depositFunds{value: 1 ether}();
        third.depositFunds{value: 1 ether}();
    }
}
