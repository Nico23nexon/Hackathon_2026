// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SampleBank} from "../src/SampleBank.sol";
import {FirewallProxy} from "../src/FirewallProxy.sol";
import {ReentrantActor, ISampleBank} from "./ReentrantActor.sol";

/// @dev Accepts short calldata so RESTRICTED_FUNCTION can be tested without a
///      4-byte selector. MOCK local fixture only.
contract ShortCalldataTarget {
    function initialize() external {}

    fallback() external payable {}

    receive() external payable {}
}

/// @notice Local tests for the four outflow and access rules.
contract FirewallRulesTest is Test {
    uint256 internal constant HONEST_DEPOSIT = 10 ether;
    uint256 internal constant USER_AMOUNT = 2 ether;
    uint256 internal constant ACTOR_DEPOSIT = 1 ether;
    uint256 internal constant WINDOW_SECONDS = 60;

    address internal admin = address(0xA11CE);
    address internal stranger = address(0xBEEF);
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

    function test_maxOutflowPerTxBlocksLargeWithdraw() public {
        _enableMaxOutflowPerTx(1 ether);
        _depositAs(user, USER_AMOUNT);

        vm.prank(user);
        vm.expectRevert(
            abi.encodeWithSelector(FirewallProxy.FirewallBlocked.selector, uint8(1))
        );
        bank.withdraw();

        assertEq(bank.balances(user), USER_AMOUNT);
        assertEq(address(proxy).balance, HONEST_DEPOSIT + USER_AMOUNT);
    }

    function test_maxOutflowPerTxAllowsWithdrawAtCap() public {
        _enableMaxOutflowPerTx(USER_AMOUNT);
        _depositAs(user, USER_AMOUNT);

        uint256 before = user.balance;
        vm.prank(user);
        bank.withdraw();
        assertEq(user.balance, before + USER_AMOUNT);
        assertEq(bank.balances(user), 0);
    }

    function test_maxOutflowPerWindowBlocksSecondWithdraw() public {
        _enableMaxOutflowPerWindow(USER_AMOUNT, WINDOW_SECONDS);
        _depositAs(user, USER_AMOUNT);

        vm.prank(user);
        bank.withdraw();

        _depositAs(user, USER_AMOUNT);
        vm.prank(user);
        vm.expectRevert(
            abi.encodeWithSelector(FirewallProxy.FirewallBlocked.selector, uint8(2))
        );
        bank.withdraw();

        assertEq(bank.balances(user), USER_AMOUNT);
    }

    function test_maxOutflowPerWindowAllowsWithdrawAfterWindow() public {
        _enableMaxOutflowPerWindow(USER_AMOUNT, WINDOW_SECONDS);
        _depositAs(user, USER_AMOUNT);

        vm.prank(user);
        bank.withdraw();

        vm.warp(block.timestamp + WINDOW_SECONDS);
        _depositAs(user, USER_AMOUNT);

        uint256 before = user.balance;
        vm.prank(user);
        bank.withdraw();
        assertEq(user.balance, before + USER_AMOUNT);
        assertEq(bank.balances(user), 0);
    }

    function test_callerOutflowLimitBlocksReentrantActor() public {
        uint8 ruleType = proxy.firewallRuleCallerOutflowLimit();
        vm.prank(admin);
        proxy.firewallSetRuleEnabled(ruleType, true);

        ReentrantActor actor = new ReentrantActor(address(proxy), false);
        actor.depositFunds{value: ACTOR_DEPOSIT}();

        vm.expectRevert(
            abi.encodeWithSelector(FirewallProxy.FirewallBlocked.selector, uint8(3))
        );
        actor.attack();

        assertEq(address(actor).balance, 0);
        assertEq(address(proxy).balance, HONEST_DEPOSIT + ACTOR_DEPOSIT);
    }

    function test_callerOutflowLimitAllowsWithdrawAfterLateEnable() public {
        _depositAs(user, USER_AMOUNT);
        assertEq(proxy.firewallCallerDeposited(user), USER_AMOUNT);
        assertFalse(proxy.firewallIsRuleEnabled(proxy.firewallRuleCallerOutflowLimit()));

        uint8 ruleType = proxy.firewallRuleCallerOutflowLimit();
        vm.prank(admin);
        proxy.firewallSetRuleEnabled(ruleType, true);

        uint256 before = user.balance;
        vm.prank(user);
        bank.withdraw();
        assertEq(user.balance, before + USER_AMOUNT);
        assertEq(bank.balances(user), 0);
    }

    function test_restrictedFunctionBlocksDisallowedCaller() public {
        _restrictWithdraw(admin);
        _depositAs(user, USER_AMOUNT);

        vm.prank(user);
        vm.expectRevert(
            abi.encodeWithSelector(FirewallProxy.FirewallBlocked.selector, uint8(4))
        );
        bank.withdraw();

        assertEq(bank.balances(user), USER_AMOUNT);
    }

    function test_restrictedFunctionAllowsListedCaller() public {
        _restrictWithdraw(user);
        _depositAs(user, USER_AMOUNT);

        uint256 before = user.balance;
        vm.prank(user);
        bank.withdraw();
        assertEq(user.balance, before + USER_AMOUNT);
        assertEq(bank.balances(user), 0);
    }

    function test_restrictedFunctionHandlesShortCalldata() public {
        ShortCalldataTarget impl = new ShortCalldataTarget();
        bytes memory initData = abi.encodeCall(ShortCalldataTarget.initialize, ());
        FirewallProxy shortProxy = new FirewallProxy(address(impl), admin, initData);

        address[] memory allowed = new address[](1);
        allowed[0] = admin;
        vm.startPrank(admin);
        shortProxy.firewallSetRestrictedFunction(bytes4(0x2e1a7d4d), allowed);
        shortProxy.firewallSetRuleEnabled(shortProxy.firewallRuleRestrictedFunction(), true);
        vm.stopPrank();

        (bool success,) = address(shortProxy).call(hex"010203");
        assertTrue(success);

        (success,) = address(shortProxy).call("");
        assertTrue(success);
    }

    function test_allFiveRulesAllowNormalDepositAndWithdraw() public {
        address[] memory allowed = new address[](1);
        allowed[0] = user;

        vm.startPrank(admin);
        proxy.firewallSetMaxOutflowPerTx(USER_AMOUNT);
        proxy.firewallSetMaxOutflowPerWindow(USER_AMOUNT, WINDOW_SECONDS);
        proxy.firewallSetRestrictedFunction(SampleBank.withdraw.selector, allowed);
        proxy.firewallSetRuleEnabled(proxy.firewallRuleNoReentrancy(), true);
        proxy.firewallSetRuleEnabled(proxy.firewallRuleMaxOutflowPerTx(), true);
        proxy.firewallSetRuleEnabled(proxy.firewallRuleMaxOutflowPerWindow(), true);
        proxy.firewallSetRuleEnabled(proxy.firewallRuleCallerOutflowLimit(), true);
        proxy.firewallSetRuleEnabled(proxy.firewallRuleRestrictedFunction(), true);
        vm.stopPrank();

        _depositAs(user, USER_AMOUNT);
        assertEq(bank.balances(user), USER_AMOUNT);

        uint256 before = user.balance;
        vm.prank(user);
        bank.withdraw();
        assertEq(user.balance, before + USER_AMOUNT);
        assertEq(bank.balances(user), 0);
        assertGe(address(proxy).balance, bank.totalAccounted());
    }

    function test_strangerCannotSetRuleParameters() public {
        address[] memory allowed = new address[](1);
        allowed[0] = stranger;

        vm.startPrank(stranger);
        vm.expectRevert(FirewallProxy.NotAdmin.selector);
        proxy.firewallSetMaxOutflowPerTx(1 ether);

        vm.expectRevert(FirewallProxy.NotAdmin.selector);
        proxy.firewallSetMaxOutflowPerWindow(1 ether, WINDOW_SECONDS);

        vm.expectRevert(FirewallProxy.NotAdmin.selector);
        proxy.firewallSetRestrictedFunction(SampleBank.withdraw.selector, allowed);

        vm.expectRevert(FirewallProxy.NotAdmin.selector);
        proxy.firewallSetRuleEnabled(1, true);
        vm.stopPrank();
    }

    function test_windowSecondsRejectsZeroAndHugeValues() public {
        vm.startPrank(admin);
        vm.expectRevert(FirewallProxy.InvalidWindow.selector);
        proxy.firewallSetMaxOutflowPerWindow(1 ether, 0);

        vm.expectRevert(FirewallProxy.InvalidWindow.selector);
        proxy.firewallSetMaxOutflowPerWindow(1 ether, 365 days + 1);
        vm.stopPrank();
    }

    function test_restrictedFunctionRejectsZeroAndDedupesAllowed() public {
        address[] memory withZero = new address[](1);
        withZero[0] = address(0);
        vm.prank(admin);
        vm.expectRevert(FirewallProxy.ZeroAddress.selector);
        proxy.firewallSetRestrictedFunction(SampleBank.withdraw.selector, withZero);

        address[] memory dupes = new address[](3);
        dupes[0] = user;
        dupes[1] = user;
        dupes[2] = user;
        vm.prank(admin);
        proxy.firewallSetRestrictedFunction(SampleBank.withdraw.selector, dupes);
        assertTrue(proxy.firewallIsRestrictedAllowed(SampleBank.withdraw.selector, user));
    }

    function test_clearRestrictedFunctionAllowsCallerAgain() public {
        _restrictWithdraw(user);
        _depositAs(stranger, USER_AMOUNT);
        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(FirewallProxy.FirewallBlocked.selector, proxy.firewallRuleRestrictedFunction())
        );
        bank.withdraw();

        vm.prank(admin);
        proxy.firewallClearRestrictedFunction(SampleBank.withdraw.selector);
        assertFalse(proxy.firewallIsRestrictedSelector(SampleBank.withdraw.selector));

        uint256 before = stranger.balance;
        vm.prank(stranger);
        bank.withdraw();
        assertEq(stranger.balance, before + USER_AMOUNT);
    }

    function test_upgradeRejectsSelfAndTransferAdminWorks() public {
        vm.prank(admin);
        vm.expectRevert(FirewallProxy.InvalidImplementation.selector);
        proxy.firewallUpgradeTo(address(proxy));

        address newAdmin = address(0xAD);
        vm.prank(admin);
        proxy.firewallTransferAdmin(newAdmin);
        assertEq(proxy.firewallAdmin(), newAdmin);

        uint8 ruleType = proxy.firewallRuleNoReentrancy();
        vm.prank(admin);
        vm.expectRevert(FirewallProxy.NotAdmin.selector);
        proxy.firewallSetRuleEnabled(ruleType, true);

        vm.prank(newAdmin);
        proxy.firewallSetRuleEnabled(ruleType, true);
        assertTrue(proxy.firewallIsRuleEnabled(ruleType));
    }

    function _enableMaxOutflowPerTx(uint256 maxWei) internal {
        uint8 ruleType = proxy.firewallRuleMaxOutflowPerTx();
        vm.startPrank(admin);
        proxy.firewallSetMaxOutflowPerTx(maxWei);
        proxy.firewallSetRuleEnabled(ruleType, true);
        vm.stopPrank();
    }

    function _enableMaxOutflowPerWindow(uint256 maxWei, uint256 windowSeconds) internal {
        uint8 ruleType = proxy.firewallRuleMaxOutflowPerWindow();
        vm.startPrank(admin);
        proxy.firewallSetMaxOutflowPerWindow(maxWei, windowSeconds);
        proxy.firewallSetRuleEnabled(ruleType, true);
        vm.stopPrank();
    }

    function _restrictWithdraw(address allowedCaller) internal {
        address[] memory allowed = new address[](1);
        allowed[0] = allowedCaller;
        uint8 ruleType = proxy.firewallRuleRestrictedFunction();
        vm.startPrank(admin);
        proxy.firewallSetRestrictedFunction(SampleBank.withdraw.selector, allowed);
        proxy.firewallSetRuleEnabled(ruleType, true);
        vm.stopPrank();
    }

    function _depositAs(address account, uint256 amount) internal {
        vm.deal(account, amount);
        vm.prank(account);
        bank.deposit{value: amount}();
    }
}
