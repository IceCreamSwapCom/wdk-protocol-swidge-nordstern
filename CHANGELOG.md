# Changelog

All notable changes to `@nordstern-finance/wdk-protocol-swidge-nordstern` are recorded in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

Record every release. For each breaking change, add the steps callers need to migrate.

## [Unreleased]

## [1.0.0-beta.1] - 2026-12-15

### Added

- `NordsternProtocol`, a WDK swidge protocol for same-chain, exact-in swaps through the Nordstern aggregator on every EVM chain the Nordstern API serves.
- `quoteSwidge` with or without an account; the network fee is priced through the account's provider or `config.provider`.
- `swidge` with automatic exact-amount ERC-20 approval (including the USDT-on-Ethereum allowance reset), a fresh route after the approval, and `maxNetworkFeeBps` / `maxProtocolFeeBps` checks at protocol and call level. The swap transaction sets no `gasLimit`; the wallet estimates it.
- `skipApproval` config option: never send ERC-20 approvals, for apps that approve the Guard Contract themselves. If the allowance is too low, `swidge` throws `NordsternInsufficientAllowanceError` before sending anything.
- Optional `apiKey`, sent as `Authorization: Bearer <key>`, so an integration gets its project's own rate limit.
- Optional convenience fee (`convenienceFee`, `convenienceFeeRecipient`), reported as `protocol` (Nordstern's 20%) and `affiliate` (integrator's 80%) fees.
- `minAmountOut` support by tightening the slippage.
- `getSwidgeStatus` from on-chain state, `getSupportedChains` from the live Nordstern API.
- Errors that `swidge` throws after an approval was sent carry `transactions`, so the approval is never lost.
- `NordsternNoRouteError`, `NordsternApprovalError` and `NordsternInsufficientAllowanceError`, with the reasons in `NordsternErrorReason`, and re-exports of the WDK errors and interfaces the module uses.
