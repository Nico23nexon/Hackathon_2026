// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SampleBank} from "../src/SampleBank.sol";
import {FirewallProxy} from "../src/FirewallProxy.sol";
import {ReentrantActor, ISampleBank} from "./ReentrantActor.sol";

/// @notice Local regression tests for SampleBank and FirewallProxy NO_REENTRANCY.
contract FirewallRegressionTest is Test {
    uint256 internal constant HONEST_DEPOSIT = 10 ether;
    uint256 internal constant ACTOR_DEPOSIT = 1 ether;
    uint256 internal constant STARTING_BALANCE = HONEST_DEPOSIT + ACTOR_DEPOSIT;

    address internal admin = address(0xA11CE);
    address internal stranger = address(0xBEEF);
    address internal honest = address(0xD00D);

    SampleBank internal implementation;
    SampleBank internal bareBank;
    FirewallProxy internal proxy;
    ISampleBank internal protectedBank;

    function setUp() public {
        vm.deal(address(this), 100 ether);

        implementation = new SampleBank();

        bareBank = new SampleBank();
        _honestDeposit(ISampleBank(address(bareBank)));

        proxy = new FirewallProxy(address(implementation), admin);
        vm.prank(admin);
        SampleBank(payable(address(proxy))).initialize();
        protectedBank = ISampleBank(address(proxy));
        _honestDeposit(protectedBank);
    }

    function test_sameSampleBankCodeAndStartingBalance() public {
        ReentrantActor bareActor = _depositActor(address(bareBank), false);
        ReentrantActor protectedActor = _depositActor(address(proxy), false);

        assertEq(address(bareBank).code, address(implementation).code);
        assertEq(address(bareBank).balance, STARTING_BALANCE);
        assertEq(address(proxy).balance, STARTING_BALANCE);
        assertEq(bareBank.totalAccounted(), STARTING_BALANCE);
        assertEq(protectedBank.totalAccounted(), STARTING_BALANCE);
        assertEq(bareBank.balances(address(bareActor)), ACTOR_DEPOSIT);
        assertEq(protectedBank.balances(address(protectedActor)), ACTOR_DEPOSIT);
        assertTrue(proxy.isRuleEnabled(proxy.RULE_NO_REENTRANCY()));
    }

    function test_solvencyBreaksOnBareBank() public {
        ReentrantActor actor = _depositActor(address(bareBank), false);
        assertEq(address(bareBank).balance, STARTING_BALANCE);

        uint256 actorBefore = address(actor).balance;
        actor.attack();
        uint256 received = address(actor).balance - actorBefore;

        assertGt(received, ACTOR_DEPOSIT);
        assertLt(address(bareBank).balance, bareBank.balances(honest));
    }

    function test_solvencyHoldsBehindProxy() public {
        ReentrantActor actor = _depositActor(address(proxy), false);
        assertEq(address(proxy).balance, STARTING_BALANCE);

        vm.expectRevert(
            abi.encodeWithSelector(FirewallProxy.FirewallBlocked.selector, proxy.RULE_NO_REENTRANCY())
        );
        actor.attack();

        assertEq(address(actor).balance, 0);
        assertEq(address(proxy).balance, STARTING_BALANCE);
        assertEq(protectedBank.totalAccounted(), STARTING_BALANCE);
        assertGe(address(proxy).balance, protectedBank.totalAccounted());
    }

    function test_firewallBlockedBubblesFromNestedCall() public {
        ReentrantActor actor = _depositActor(address(proxy), false);

        vm.expectRevert(
            abi.encodeWithSelector(FirewallProxy.FirewallBlocked.selector, uint8(0))
        );
        actor.attack();
    }

    function test_catchingActorReceivesNoMoreThanDeposit() public {
        ReentrantActor actor = _depositActor(address(proxy), true);

        actor.attack();

        assertLe(address(actor).balance, ACTOR_DEPOSIT);
        assertEq(address(actor).balance, ACTOR_DEPOSIT);
        assertGe(address(proxy).balance, protectedBank.totalAccounted());
    }

    function test_normalUsersCanDepositAndWithdrawOnBareBank() public {
        _assertNormalUse(ISampleBank(address(bareBank)));
    }

    function test_normalUsersCanDepositAndWithdrawBehindProxy() public {
        _assertNormalUse(protectedBank);
    }

    function test_strangerCannotInitializeImplementation() public {
        vm.prank(stranger);
        vm.expectRevert(SampleBank.AlreadyInitialized.selector);
        implementation.initialize();
    }

    function test_strangerCannotChangeRules() public {
        uint8 ruleType = proxy.RULE_NO_REENTRANCY();
        vm.prank(stranger);
        vm.expectRevert(FirewallProxy.NotAdmin.selector);
        proxy.setRuleEnabled(ruleType, false);
    }

    function test_strangerCannotChangeImplementation() public {
        SampleBank other = new SampleBank();
        vm.prank(stranger);
        vm.expectRevert(FirewallProxy.NotAdmin.selector);
        proxy.upgradeTo(address(other));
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
