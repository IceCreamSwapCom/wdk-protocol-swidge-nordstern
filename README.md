# @nordstern/wdk-protocol-swidge-nordstern

WDK swidge module for [Nordstern](https://nordstern.finance), the DEX aggregator. It gives any WDK EVM wallet account the best same-chain swap route across all liquidity Nordstern indexes, on every EVM chain Nordstern serves (about 100).

Routes are split across pools, simulated on-chain before they are returned, and executed through the Nordstern Guard Contract, which enforces the minimum output on-chain. The Nordstern API works without an API key; an optional key gives your project its own rate limit.

**Scope of this version:** same-chain swaps, exact-in only. Cross-chain operations and exact-out swaps throw a `ValueError` (see [Unsupported options](#unsupported-options)).

## Installation

```bash
npm install @nordstern/wdk-protocol-swidge-nordstern
```

## Usage

### With WDK

```javascript
import WDK from '@tetherto/wdk'
import WalletManagerEvm from '@tetherto/wdk-wallet-evm'
import NordsternProtocol from '@nordstern/wdk-protocol-swidge-nordstern'

const USDT = '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2' // USDT on Base
const NATIVE = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE' // or 'native'

const wdk = new WDK(seedPhrase)
  .registerWallet('base', WalletManagerEvm, { provider: 'https://mainnet.base.org' })
  .registerProtocol('base', 'nordstern', NordsternProtocol, {
    chainId: 8453,
    referrer: 'https://your-app.example' // your app's URL or name, so Nordstern can attribute your volume
  })

const account = await wdk.getAccount('base', 0)
const nordstern = account.getSwidgeProtocol('nordstern')

// 1. Quote (non-binding)
const quote = await nordstern.quoteSwidge({
  fromToken: NATIVE,
  toToken: USDT,
  fromTokenAmount: 10n ** 16n, // 0.01 ETH
  slippage: 0.005 // 0.5%
})

console.log(quote.toTokenAmount, quote.toTokenAmountMin, quote.fees)

// 2. Execute: same options, no quote object. ERC-20 approvals are handled for you.
const result = await nordstern.swidge({
  fromToken: NATIVE,
  toToken: USDT,
  fromTokenAmount: 10n ** 16n,
  slippage: 0.005
})

// 3. Poll the status until it is terminal
let status
do {
  await new Promise(resolve => setTimeout(resolve, 2000))
  status = (await nordstern.getSwidgeStatus(result.id)).status
} while (status === 'pending')
```

### Standalone, without an account (quotes and discovery)

```javascript
import NordsternProtocol from '@nordstern/wdk-protocol-swidge-nordstern'

const nordstern = new NordsternProtocol(undefined, {
  chainId: 8453,
  provider: 'https://mainnet.base.org' // optional: adds the network fee to quotes
})

const chains = await nordstern.getSupportedChains()
const quote = await nordstern.quoteSwidge({ fromToken: 'native', toToken: USDT, fromTokenAmount: 10n ** 16n })
```

## Configuration

| Field | Type | Default | Description |
|---|---|---|---|
| `chainId` | `number` | the provider's `eth_chainId` | The EVM chain to swap on. Required when there is no account. |
| `provider` | `string \| EIP-1193` | the account's provider | JSON-RPC URL or provider, used to price gas and read transaction status. |
| `defaultSlippage` | `number` | `0.005` | Slippage as a decimal, used when a call sets none. |
| `convenienceFee` | `number` | none | Optional fee charged on top of the swap, as a decimal of the output (max `0.1`). |
| `convenienceFeeRecipient` | `string` | none | Receives the integrator's share of the convenience fee. Required with `convenienceFee`. |
| `maxNetworkFeeBps` | `number \| bigint` | none | Reject swaps whose gas cost exceeds this many bps of the input. |
| `maxProtocolFeeBps` | `number \| bigint` | none | Reject swaps whose protocol fee exceeds this many bps of the input. |
| `referrer` | `string` | `https://wdk.tether.io` | Referer header sent to the Nordstern API to identify the integrator. Set it to your app's URL or name. |
| `baseUrl` | `string` | `https://api.nordstern.finance` | Nordstern API base URL. |
| `timeout` | `number` | `20000` | Nordstern API request timeout, in ms. |
| `apiKey` | `string` | none | Optional Nordstern API key (free at [portal.nordstern.finance](https://portal.nordstern.finance), see the [docs](https://docs.nordstern.finance/api-keys)), sent as `Authorization: Bearer <key>`. Gives your project its own rate limit; see [Rate limits](#rate-limits). |
| `approvalTimeout` | `number` | `120000` | How long to wait for an approval to be mined, in ms. |
| `skipApproval` | `boolean` | `false` | Never send ERC-20 approvals, for apps that approve the Guard Contract themselves. A too-low allowance throws `NordsternInsufficientAllowanceError` before anything is sent. |

`maxNetworkFeeBps` and `maxProtocolFeeBps` can also be passed per call as the second argument of `swidge`, which overrides the protocol configuration.

## Supported chains

Every EVM chain the Nordstern API serves, about 100 today, including Ethereum, Base, Arbitrum, Optimism, BSC, Polygon, Avalanche, HyperEVM, Sonic, Linea, Mantle, Unichain, World Chain and Plasma. `getSupportedChains()` returns the live list from `https://api.nordstern.finance/chains`; see also the [Nordstern docs](https://docs.nordstern.finance/supported-chains).

## Supported tokens

Any token with on-chain liquidity that Nordstern indexes, passed by contract address. Use `0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE`, `'native'` or the zero address for the chain's native token. Nordstern has no token list, so `getSupportedTokens()` throws `NotImplementedError`.

## How a swap executes

1. Fetch a route from `GET /aggregator/{chainId}`.
2. For an ERC-20 input with too low an allowance: check the fee limits, approve exactly the input amount for the Guard Contract (on Ethereum, a non-zero USDT allowance is reset to 0 first), wait for the approval, and fetch a fresh route (with `skipApproval`, throw `NordsternInsufficientAllowanceError` instead, without sending anything). The approval covers only this swap, so an ERC-20 input usually needs a new approval each time; native inputs never need one.
3. Check the fee limits and send the swap transaction.

The result `id` is `'<chainId>:<swapTxHash>'`. Approvals appear in `transactions` with type `approval`, the swap with type `source`.

## Status mapping

A Nordstern swap is one same-chain transaction, so the status is read from the chain.

| Chain state | `SwidgeStatus` |
|---|---|
| Transaction known, not mined yet | `pending` |
| Mined, succeeded (output delivered to the recipient) | `completed` |
| Mined, reverted (input stays in the wallet; gas is spent) | `failed` |
| Dropped or replaced before being mined | `failed` |
| Unknown to the network | throws `NoSuchElementError` |

`action-required`, `refund-pending`, `refunded`, `cancelled`, `expired` and `partial` are never returned: a same-chain swap is atomic.

## Fee mapping

| Nordstern cost | `SwidgeFeeType` | Token | `included` | Legacy `bridge`/`quoteBridge` field |
|---|---|---|---|---|
| Gas: `gasEstimate × eth_gasPrice` | `network` | native (`0xEeee…`) | `false` | `fee` |
| Nordstern's 20% share of the convenience fee (zero without one) | `protocol` | output token | `true` | `bridgeFee` |
| Integrator's 80% share of the convenience fee | `affiliate` | output token | `true` | not visible |

- Nordstern charges no protocol fee of its own, so the `protocol` entry is `0` unless a convenience fee is set. It is always present, so `fees` is never empty.
- The `network` entry is left out of a quote when no provider is available to price gas (no account and no `provider`).
- The `network` entry covers the swap transaction only. When an ERC-20 input needs an approval first (see [How a swap executes](#how-a-swap-executes)), that approval's gas is extra: it is not in the quote and not checked against `maxNetworkFeeBps`. An approval typically uses about 45,000–60,000 gas.
- **Positive slippage:** the quoted `toTokenAmount` is also Nordstern's surplus threshold. If a swap executes better than quoted, the recipient receives the quoted amount and Nordstern keeps the surplus above it. The recipient never receives less than `toTokenAmountMin`, which the Guard Contract enforces on-chain. This is not a fee on the quoted amounts, so it is not listed in `fees`.
- **Fee limits:** the protocol fee is compared with the gross output. The network fee is compared with the input (native input), the output (native output), or converted with Nordstern USD prices (`GET /prices/{chainId}`) and the input token's decimals. If a needed conversion is not available, the swap is rejected with `MaximumFeeExceededError`.
- The legacy `swap`/`quoteSwap` helpers in the WDK base class add all fee amounts into one `fee`. With a convenience fee, that sum mixes wei with output-token units; use `quoteSwidge` for an itemised breakdown.

## Errors

| Error | When |
|---|---|
| `ValueError` | Invalid options, a cross-chain `toChain`, `toTokenAmount` (exact-out), HTTP 400/404, or a JSON 403 from the API. |
| `InvalidTokenError` | `fromToken` or `toToken` is not an address or native alias. |
| `AccountRequiredError` | `swidge` without a full wallet account. |
| `NordsternNoRouteError` (a `SwidgeError`, reason `NO_ROUTE`) | HTTP 422: no route, or the route reverted in simulation. Not retryable with the same inputs. |
| `SwidgeError` (reason `COULD_NOT_MET_THRESHOLD`) | `minAmountOut` is above what the best route guarantees. |
| `NordsternApprovalError` (a `SwidgeError`, reason `APPROVAL_FAILED`) | The approval reverted, was dropped, or was not mined in time. |
| `NordsternInsufficientAllowanceError` (a `SwidgeError`, reason `INSUFFICIENT_ALLOWANCE`) | `skipApproval` is set and the allowance is lower than the input. Has `spender`, `allowance` and `required`. Nothing was sent. |
| `MaximumFeeExceededError` | A fee is over its limit, or cannot be checked against it. |
| `ProviderError` | The Nordstern API or RPC failed (HTTP 5xx, timeout, network error, network-level block). Retryable. Also a rate limit (HTTP 429: retry after the time in the message) and a rejected `apiKey` (HTTP 401, reason `UNAUTHORIZED`: fix the key; not retryable). |
| `NoSuchElementError` | `getSwidgeStatus` for a hash the network does not know. |

The legacy `swap` and `quoteSwap` helpers wrap `SwidgeError`s in `SwapError`.

## Unsupported options

| Option | Behaviour |
|---|---|
| `toChain` other than the source chain | `ValueError`. Legacy `bridge`/`quoteBridge` therefore throw too. |
| `toTokenAmount` (exact-out) | `ValueError` |
| `refundAddress` | Ignored: a same-chain swap is atomic and never refunds. |

`minAmountOut` is supported: if the route's on-chain minimum is below it, the slippage is tightened and the route fetched again.

## Account support

Built and tested for `@tetherto/wdk-wallet-evm` accounts. Accounts need `getAddress` and `sendTransaction`, plus `approve` for ERC-20 inputs; `getAllowance`, `waitForTransaction` and `getTransaction` are used when present, with JSON-RPC fallbacks. ERC-4337 accounts (`@tetherto/wdk-wallet-evm-erc-4337`) are not supported yet.

## Rate limits

Quote requests (`/aggregator`) are rate limited. With an `apiKey` they count against your project's own limit. Without one they share limits with other clients: per `Referer`, so set `referrer` to your app rather than relying on the shared WDK default, and per network. Past a limit the API answers HTTP 429, which surfaces as a `ProviderError` whose message says how long to wait. See the [Nordstern rate limits](https://docs.nordstern.finance/rate-limits).

An API key identifies your project. Keep it on a server you control where you can: in an app that ships to users' devices, anyone can read it and spend your limit.

Fetch quotes on user activity rather than on idle polling.

## Development

```bash
npm install
npm test          # unit tests (mocked API and account)
npm run lint      # standard
npm run build:types
node tests/e2e/live-quote.js   # live quotes against the Nordstern API, no wallet needed
```

`tests/wdk-core.test.js` loads the module through `@tetherto/wdk` exactly as an app does (`registerWallet`, `registerProtocol`, `getSwidgeProtocol`).

To execute real routes without real funds, swap on a local fork with a throwaway WDK wallet:

```bash
anvil --fork-url https://mainnet.base.org   # in another terminal
npm run e2e:fork                            # 0.01 ETH -> USDC, then USDC -> ETH (approval path)
```

## Support

Questions, integration help and bug reports: [Telegram](https://t.me/nordstern_fi).

## Security

See [SECURITY.md](SECURITY.md).

## License

Apache-2.0
