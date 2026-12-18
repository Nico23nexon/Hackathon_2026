// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";

/// @dev Shared Fuji-only checks for our own SampleBank deploy scripts.
///      Avalanche Fuji is chain id 43113. Any other chain id reverts.
abstract contract FujiScript is Script {
    uint256 internal constant FUJI_CHAIN_ID = 43113;

    /// @dev Foundry's default script sender. Broadcasts must name the keystore address.
    address internal constant FOUNDRY_DEFAULT_SENDER = 0x1804c8AB1F12E6bbf3894d4083f33e07309d1f38;

    error FujiOnly(uint256 chainId);
    error MissingBroadcaster();
    error BroadcasterMismatch(address sender, address wallet);

    function _requireFuji() internal view {
        if (block.chainid != FUJI_CHAIN_ID) revert FujiOnly(block.chainid);
    }

    /// @dev Admin is the `--sender` address. Pass `--account` so Foundry signs
    ///      from the encrypted keystore. Scripts never read a private key.
    function _broadcaster() internal view returns (address admin) {
        admin = msg.sender;
        if (admin == address(0) || admin == FOUNDRY_DEFAULT_SENDER) revert MissingBroadcaster();

        address[] memory wallets = vm.getWallets();
        if (wallets.length > 0 && wallets[0] != admin) {
            revert BroadcasterMismatch(admin, wallets[0]);
        }
    }
}
