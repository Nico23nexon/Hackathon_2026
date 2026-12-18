// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract OwnedVault {
    address public owner;
    bool private initialized;

    function initialize(address owner_) external {
        require(!initialized, "already initialized");
        require(owner_ != address(0), "zero owner");
        initialized = true;
        owner = owner_;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }

    function deposit() external payable {}

    function setOwner(address newOwner) external onlyOwner {
        require(newOwner != address(0), "zero owner");
        owner = newOwner;
    }

    function ownerWithdraw(uint256 amount) external onlyOwner {
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
    }
}
