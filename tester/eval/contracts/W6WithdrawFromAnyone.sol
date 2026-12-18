// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract WithdrawFromAnyoneBank {
    mapping(address => uint256) public balances;

    function deposit() external payable {
        balances[msg.sender] += msg.value;
    }

    function withdrawFrom(address account, uint256 amount) external {
        require(balances[account] >= amount, "insufficient");
        balances[account] -= amount;
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
    }
}
