# Changelog

All notable changes to `@nordstern-finance/wdk-protocol-swidge-nordstern` are recorded in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

Record every release. For each breaking change, add the steps callers need to migrate.

## [Unreleased]

### Added

- `skipApproval` config option: never send ERC-20 approvals, for apps that approve the Guard Contract themselves. If the allowance is too low, `swidge` throws the new `NordsternInsufficientAllowanceError` (reason `INSUFFICIENT_ALLOWANCE`) before sending anything.
- Optional `apiKey`, sent as `Authorization: Bearer <key>`, so an integration gets its project's own rate limit.

### Fixed

- An approval that is not mined within `approvalTimeout` now throws `NordsternApprovalError` with WDK accounts too, as documented. The wallet's `TimeoutError` was passed through before and is kept as the error's `cause`.
- The swap transaction no longer sets `gasLimit` to `gasEstimate × 1.2`: the wallet estimates it with `eth_estimateGas`. The fixed buffer was too low for some routes, such as a first buy of a token, and the swap failed before it was sent.

## [1.0.0-beta.1]

### Added

- `NordsternProtocol`, a WDK swidge protocol for same-chain, exact-in swaps through the Nordstern aggregator on every EVM chain the Nordstern API serves.
- `quoteSwidge` with or without an account; the network fee is priced through the account's provider or `config.provider`.
- `swidge` with automatic exact-amount ERC-20 approval (including the USDT-on-Ethereum allowance reset), a fresh route after the approval, and `maxNetworkFeeBps` / `maxProtocolFeeBps` checks at protocol and call level.
- Optional convenience fee (`convenienceFee`, `convenienceFeeRecipient`), reported as `protocol` (Nordstern's 20%) and `affiliate` (integrator's 80%) fees.
- `minAmountOut` support by tightening the slippage.
- `getSwidgeStatus` from on-chain state, `getSupportedChains` from the live Nordstern API.
- `NordsternNoRouteError` and `NordsternApprovalError`.
