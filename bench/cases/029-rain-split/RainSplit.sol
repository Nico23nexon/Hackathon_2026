// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract RainSplit {
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroRecipient();
    error ZeroAmount();
    error BadAmount();
    error TransferFailed();

    bool public initialized;
    address public major;
    address public minor;

    function initialize(address major_, address minor_) external {
        if (initialized) revert AlreadyInitialized();
        if (major_ == address(0) || minor_ == address(0)) revert ZeroRecipient();
        initialized = true;
        major = major_;
        minor = minor_;
    }

    function split() external payable {
        if (!initialized) revert NotInitialized();
        if (msg.value == 0) revert ZeroAmount();
        if (msg.value % 4 != 0) revert BadAmount();
        uint256 majorShare = (msg.value * 3) / 4;
        uint256 minorShare = msg.value / 4;
        (bool majorOk, ) = major.call{value: majorShare}("");
        if (!majorOk) revert TransferFailed();
        (bool minorOk, ) = minor.call{value: minorShare}("");
        if (!minorOk) revert TransferFailed();
    }
}
