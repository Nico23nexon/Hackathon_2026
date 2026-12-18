// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/console2.sol";
import {SampleBank} from "../src/SampleBank.sol";
import {FirewallProxy} from "../src/FirewallProxy.sol";
import {ReentrantActor, ISampleBank} from "../test/ReentrantActor.sol";
import {FujiScript} from "./Fuji.sol";

/// @notice Fuji demo of two SampleBank copies behind FirewallProxy.
/// @dev One proxy keeps zero rules. The admin enables NO_REENTRANCY on the other.
///      Native AVAX only. The protected reentrant call is left for a follow-up
///      `cast send --gas-limit` so the reverted transaction can appear on the
///      block explorer. Forge gas estimation cannot price a reverting broadcast.
contract DemoFuji is FujiScript {
    uint256 internal constant HONEST_DEPOSIT = 0.05 ether;
    uint256 internal constant USER_AMOUNT = 0.01 ether;
    uint256 internal constant ACTOR_DEPOSIT = 0.01 ether;

    /// @dev Manual gas limit for the expected protected revert.
    uint256 public constant PROTECTED_ATTACK_GAS_LIMIT = 1_000_000;

    error ZeroRulesActorDidNotReceiveMoreThanDeposit();
    error ProtectedAttackAllowed();
    error ProtectedAttackUnexpectedRevert();
    error RuleStateMismatch();
    error NormalUseFailed();

    function run() external {
        _requireFuji();

        address admin = _broadcaster();
        bytes memory initData = abi.encodeCall(SampleBank.initialize, ());

        vm.startBroadcast();
        SampleBank implementation = new SampleBank();
        FirewallProxy zeroRulesProxy = new FirewallProxy(address(implementation), admin, initData);
        FirewallProxy protectedProxy = new FirewallProxy(address(implementation), admin, initData);
        protectedProxy.firewallSetRuleEnabled(protectedProxy.firewallRuleNoReentrancy(), true);

        ISampleBank zeroRulesBank = ISampleBank(address(zeroRulesProxy));
        ISampleBank protectedBank = ISampleBank(address(protectedProxy));

        // SampleBank.withdraw pays the caller's full balance, so normal use
        // runs before the honest deposit that funds the reentrant test call.
        _normalUse(zeroRulesBank, admin);
        _normalUse(protectedBank, admin);

        zeroRulesBank.deposit{value: HONEST_DEPOSIT}();
        protectedBank.deposit{value: HONEST_DEPOSIT}();

        ReentrantActor zeroRulesActor = new ReentrantActor(address(zeroRulesProxy), false);
        ReentrantActor protectedActor = new ReentrantActor(address(protectedProxy), false);
        zeroRulesActor.depositFunds{value: ACTOR_DEPOSIT}();
        protectedActor.depositFunds{value: ACTOR_DEPOSIT}();

        uint256 zeroRulesBefore = address(zeroRulesActor).balance;
        zeroRulesActor.attack();
        uint256 zeroRulesReceived = address(zeroRulesActor).balance - zeroRulesBefore;
        vm.stopBroadcast();

        if (
            zeroRulesProxy.firewallIsRuleEnabled(zeroRulesProxy.firewallRuleNoReentrancy())
                || !protectedProxy.firewallIsRuleEnabled(protectedProxy.firewallRuleNoReentrancy())
        ) {
            revert RuleStateMismatch();
        }
        if (zeroRulesReceived <= ACTOR_DEPOSIT) revert ZeroRulesActorDidNotReceiveMoreThanDeposit();

        _assertProtectedAttackReverts(protectedActor);

        console2.log("chainId", block.chainid);
        console2.log("admin", admin);
        console2.log("SampleBank", address(implementation));
        console2.log("zeroRulesProxy", address(zeroRulesProxy));
        console2.log("protectedProxy", address(protectedProxy));
        console2.log("zeroRulesActor", address(zeroRulesActor));
        console2.log("protectedActor", address(protectedActor));
        console2.log("zeroRulesReceived", zeroRulesReceived);
        console2.log("protectedAttackGasLimit", PROTECTED_ATTACK_GAS_LIMIT);
        console2.log("zero-rule copy allowed the reentrant test call");
        console2.log("protected copy rejected the same reentrant test call");
        console2.log("send protectedActor.attack() with the printed gas limit to mine the revert");
    }

    function _normalUse(ISampleBank bank, address user) private {
        uint256 beforeDeposit = bank.balances(user);
        bank.deposit{value: USER_AMOUNT}();
        if (bank.balances(user) != beforeDeposit + USER_AMOUNT) revert NormalUseFailed();

        bank.withdraw();
        if (bank.balances(user) != beforeDeposit) revert NormalUseFailed();
    }

    function _assertProtectedAttackReverts(ReentrantActor protectedActor) private {
        try protectedActor.attack() {
            revert ProtectedAttackAllowed();
        } catch (bytes memory reason) {
            bytes memory expected =
                abi.encodeWithSelector(FirewallProxy.FirewallBlocked.selector, uint8(0));
            if (keccak256(reason) != keccak256(expected)) revert ProtectedAttackUnexpectedRevert();
        }
    }
}
