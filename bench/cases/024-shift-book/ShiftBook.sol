// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract ShiftBook {
    error AlreadyInitialized();
    error NotInitialized();
    error NotEmployer();
    error ZeroAddress();
    error ZeroAmount();
    error InsufficientFunds();
    error TransferFailed();

    bool public initialized;
    address public employer;
    mapping(address => uint256) public wages;

    function initialize(address employer_) external {
        if (initialized) revert AlreadyInitialized();
        if (employer_ == address(0)) revert ZeroAddress();
        initialized = true;
        employer = employer_;
    }

    function fund() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.sender != employer) revert NotEmployer();
        if (msg.value == 0) revert ZeroAmount();
    }

    function setWage(address employee, uint256 amount) external {
        if (!initialized) revert NotInitialized();
        if (msg.sender != employer) revert NotEmployer();
        if (employee == address(0)) revert ZeroAddress();
        wages[employee] = amount;
    }

    function pay(address employee) external {
        if (!initialized) revert NotInitialized();
        if (msg.sender != employer) revert NotEmployer();
        uint256 amount = wages[employee];
        if (amount == 0) revert ZeroAmount();
        if (address(this).balance < amount) revert InsufficientFunds();
        wages[employee] = 0;
        (bool ok, ) = employee.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
