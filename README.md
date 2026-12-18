# @nordstern-finance/wdk-protocol-swidge-nordstern

<a href="https://docs.wdk.tether.io"><img alt="Built with WDK" height="30" src="assets/built-with-wdk.png"></a>

WDK swidge module for [Nordstern](https://nordstern.finance), the DEX aggregator. It gives any WDK EVM wallet account the best same-chain swap route across all liquidity Nordstern indexes, on every EVM chain Nordstern serves (about 100).

Routes are split across pools, simulated on-chain before they are returned, and executed through the Nordstern Guard Contract, which enforces the minimum output on-chain. The Nordstern API works without an API key; an optional key gives your project its own rate limit.

**Scope of this version:** same-chain swaps, exact-in only. Cross-chain operations and exact-out swaps throw a `ValueError` (see [Unsupported options](#unsupported-options)).

## Installation

```bash
npm install @nordstern-finance/wdk-protocol-swidge-nordstern
```

## Usage

### With WDK

```javascript
import WDK from '@tetherto/wdk'
import WalletManagerEvm from '@tetherto/wdk-wallet-evm'
import NordsternProtocol from '@nordstern-finance/wdk-protocol-swidge-nordstern'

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
import NordsternProtocol from '@nordstern-finance/wdk-protocol-swidge-nordstern'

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

Right after `swidge` returns, a load-balanced RPC (such as `https://mainnet.base.org`) may answer from a node that has not seen the transaction yet, so `getSwidgeStatus` can throw `NoSuchElementError` for a few seconds. When polling a fresh id, treat that error as `pending` and retry.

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

| Error | When | What to do |
|---|---|---|
| `ValueError` | Invalid options, a cross-chain `toChain`, `toTokenAmount` (exact-out), HTTP 400/404, or a JSON 403 from the API. | Fix the options. For a 404, check the chain against `getSupportedChains()`. |
| `InvalidTokenError` | `fromToken` or `toToken` is not an address or native alias. | Pass a token contract address, or `'native'` for the native token. |
| `AccountRequiredError` | `swidge` without a full wallet account. | Create the protocol with a full wallet account, not a read-only one. |
| `NordsternNoRouteError` (a `SwidgeError`, reason `NO_ROUTE`) | HTTP 422: no route, or the route reverted in simulation. Not retryable with the same inputs. | Try another amount or pair. |
| `SwidgeError` (reason `COULD_NOT_MET_THRESHOLD`) | `minAmountOut` is above what the best route guarantees. | Lower `minAmountOut`, or quote again later. |
| `NordsternApprovalError` (a `SwidgeError`, reason `APPROVAL_FAILED`) | The approval reverted, was dropped, or was not mined in time. | Check the approval transaction and the gas balance, then call `swidge` again. |
| `NordsternInsufficientAllowanceError` (a `SwidgeError`, reason `INSUFFICIENT_ALLOWANCE`) | `skipApproval` is set and the allowance is lower than the input. Has `spender`, `allowance` and `required`. Nothing was sent. | Approve the input token for the Guard Contract first, or unset `skipApproval`. |
| `MaximumFeeExceededError` | A fee is over its limit, or cannot be checked against it. | Raise the limit, swap a larger amount, or retry when gas is cheaper. Without a provider the network fee cannot be checked: pass `provider` or use an account connected to one. |
| `ProviderError` | The Nordstern API or RPC failed (HTTP 5xx, timeout, network error, network-level block). Retryable. | Retry with backoff. |
| `ProviderError` (reason `UNAUTHORIZED`) | HTTP 401: the API rejected `apiKey`. | Fix `apiKey`, or leave it out to send keyless requests. Not retryable as is. |
| `ProviderError` (HTTP 429) | A rate limit was reached. The message gives the wait from `Retry-After`. | Wait that long, then retry. Set `apiKey`, or at least your own `referrer`, to get a limit of your own. |
| `ProviderRequiredError` | An RPC read is needed (for example `getSwidgeStatus`) but there is no account and no `provider`. | Pass `provider`, or create the protocol with an account connected to one. |
| `NoSuchElementError` | `getSwidgeStatus` for a hash the network does not know. | Check the id. A transaction sent moments ago may not have reached the node yet: poll again shortly. |

An error that `swidge` throws after an approval was sent carries `transactions`: the approvals already on-chain, in the same shape as the result's `transactions`. Nothing is sent again on the next call if the allowance is already enough.

The legacy `swap` and `quoteSwap` helpers wrap `SwidgeError`s in `SwapError`.

Every error class above, WDK's base `WdkError`, the `SwapError` and `BridgeError` thrown by the inherited `swap` and `bridge` methods, and the `SwidgeErrorReason`, `ProviderErrorReason`, `SwapErrorReason`, `BridgeErrorReason` and `NordsternErrorReason` reason maps can be imported from this package:

```js
import { MaximumFeeExceededError, NordsternNoRouteError, ProviderError } from '@nordstern-finance/wdk-protocol-swidge-nordstern'
```

## Unsupported options

| Option | Behaviour |
|---|---|
| `toChain` other than the source chain | `ValueError`. Legacy `bridge`/`quoteBridge` therefore throw too. |
| `toTokenAmount` (exact-out) | `ValueError` |
| `refundAddress` | Ignored: a same-chain swap is atomic and never refunds. |

`minAmountOut` is supported: if the route's on-chain minimum is below it, the slippage is tightened and the route fetched again.

## Supported WDK versions

Built and tested with `@tetherto/wdk-wallet` 1.0.0-beta.28 (the module requires `^1.0.0-beta.28`), `@tetherto/wdk` 1.0.0-beta.24 and `@tetherto/wdk-wallet-evm` 1.0.0-beta.29.

## Account support

Built and tested for `@tetherto/wdk-wallet-evm` accounts. Accounts need `getAddress` and `sendTransaction`, plus `approve` for ERC-20 inputs; `getAllowance`, `waitForTransaction` and `getTransaction` are used when present, with JSON-RPC fallbacks. ERC-4337 accounts (`@tetherto/wdk-wallet-evm-erc-4337`) are not supported yet.

## Known limitations

- Same-chain, exact-in swaps only: cross-chain operations and exact-out swaps throw (see [Unsupported options](#unsupported-options)).
- ERC-4337 accounts are not supported yet.
- `getSupportedTokens()` throws `NotImplementedError`: Nordstern has no token list, and any token with indexed liquidity can be swapped.
- The `network` fee covers the swap transaction only. The gas of an ERC-20 approval is extra and is not checked against `maxNetworkFeeBps`.
- No testnet integration tests: Nordstern is not deployed on testnets. The swap path is tested on a local Base mainnet fork (`npm run e2e:fork`) and against the live API (`tests/e2e/live-quote.js`).
- Chains the API serves but this version does not know yet are listed with the API's chain name and `'NATIVE'` as the native token symbol.
- Live quotes were checked on every chain the API lists (December 2026): 73 of 79 returned a route. On Celo, Flare, Songbird, Story and Reya the API found no route beyond wrapping the native token, and on Ultron it answered every request with a simulation error. These chains stay listed because the API serves them; quotes there throw `NordsternNoRouteError` or `ProviderError` until liquidity is indexed.

## Requests and data

The module talks only to the Nordstern API (`baseUrl`, default `https://api.nordstern.finance`) and to the RPC of the wallet account or `config.provider`. It sends no telemetry and writes no logs.

| Request | When | What it sends |
|---|---|---|
| `GET /aggregator/{chainId}` | `quoteSwidge`, and `swidge` (again after an approval, or to meet `minAmountOut`) | Input and output token, amount, slippage, recipient (the account address unless `recipient` is set; a fixed placeholder for quotes without an account), and `convenienceFee` with its recipient when configured |
| `GET /prices/{chainId}` | Token-to-token swaps with `maxNetworkFeeBps` set, to convert the network fee | The native token and the input token |
| `GET /chains` | `getSupportedChains`, once per instance | Nothing |
| JSON-RPC | Chain id (when `chainId` is not set), gas price, token decimals and allowance, receipts for approvals and `getSwidgeStatus` | Standard `eth_*` calls to your own provider |

Every API request carries the `Referer` header (`referrer`, default `https://wdk.tether.io`) and, when `apiKey` is set, `Authorization: Bearer <apiKey>`.

## Rate limits

Quote requests (`/aggregator`) are rate limited. With an `apiKey` they count against your project's own limit. Without one they share limits with other clients: per `Referer`, so set `referrer` to your app rather than relying on the shared WDK default, and per network. Past a limit the API answers HTTP 429, which surfaces as a `ProviderError` whose message says how long to wait. See the [Nordstern rate limits](https://docs.nordstern.finance/rate-limits). Need a higher limit? Create a free account at [portal.nordstern.finance](https://portal.nordstern.finance) and pass its key as `apiKey`.

An API key identifies your project. Keep it on a server you control where you can: in an app that ships to users' devices, anyone can read it and spend your limit.

Fetch quotes on user activity rather than on idle polling.

## Development

```bash
npm install
npm test          # unit tests (mocked API and account)
npm run lint      # standard
node tests/e2e/live-quote.js   # live quotes on Base and Arbitrum, no wallet needed
```

**Real funds:** with `E2E_SWAP=1` and `WDK_SEED_PHRASE` set, `live-quote.js` also sends two real swaps on Base mainnet from account 0 of that seed phrase (0.0001 ETH to USDC, then the USDC back). Use a throwaway wallet holding only a little ETH, and set the variables in your own shell; never commit them. `E2E_RPC` overrides the Base RPC URL.

`types/` is maintained by hand: do not regenerate it with `npm run build:types`, which leaves out the swidge methods whose signatures match the base class.

`tests/wdk-core.test.js` loads the module through `@tetherto/wdk` exactly as an app does (`registerWallet`, `registerProtocol`, `getSwidgeProtocol`).

To execute real routes without real funds, swap on a local fork with a throwaway WDK wallet (`FORK_RPC` overrides the fork URL, default `http://127.0.0.1:8545`):

```bash
anvil --fork-url https://mainnet.base.org   # in another terminal
npm run e2e:fork                            # 0.01 ETH -> USDC, then USDC -> ETH (approval path)
```

## Support

Questions and integration help: [Telegram](https://t.me/nordstern_fi). Bugs: [GitHub issues](https://github.com/IceCreamSwapCom/wdk-protocol-swidge-nordstern/issues).

## Security

See [SECURITY.md](SECURITY.md).

## License

Apache-2.0
