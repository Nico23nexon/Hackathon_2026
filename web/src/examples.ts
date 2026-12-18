/** Copied as text from tester/eval/contracts. Not imported from tester/. */

export const EXAMPLE_BUGGY_BANK = `// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract UnsafeReentrancyBank {
    mapping(address => uint256) public balances;

    function deposit() external payable {
        balances[msg.sender] += msg.value;
    }

    function withdraw() external {
        uint256 amount = balances[msg.sender];
        require(amount > 0, "nothing to withdraw");
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
        balances[msg.sender] = 0;
    }
}
`;

export const EXAMPLE_MISSING_OWNER = `// SPDX-License-Identifier: MIT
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
`;

export const EXAMPLE_SAFE_CONTRACT = `// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract SimpleBank {
    mapping(address => uint256) public balances;

    function deposit() external payable {
        balances[msg.sender] += msg.value;
    }

    function withdraw(uint256 amount) external {
        require(balances[msg.sender] >= amount, "insufficient");
        balances[msg.sender] -= amount;
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
    }
}
`;

export const CONTRACT_EXAMPLES = [
  { id: "buggy-bank", label: "Bank with a bug", source: EXAMPLE_BUGGY_BANK },
  { id: "missing-owner", label: "Missing owner check", source: EXAMPLE_MISSING_OWNER },
  { id: "safe", label: "Safe contract", source: EXAMPLE_SAFE_CONTRACT },
] as const;
