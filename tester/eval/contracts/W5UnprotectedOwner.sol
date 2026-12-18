// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract UnprotectedOwnerVault {
    address public owner;
    bool private initialized;

    function initialize(address owner_) external {
        require(!initialized, "already initialized");
        initialized = true;
        owner = owner_;
    }

    function deposit() external payable {}

    function setOwner(address newOwner) external {
        owner = newOwner;
    }

    function ownerWithdraw(uint256 amount) external {
        require(msg.sender == owner, "not owner");
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
    }
}
