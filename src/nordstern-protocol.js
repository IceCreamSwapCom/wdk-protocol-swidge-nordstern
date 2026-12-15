// Copyright 2026 Nordstern
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

'use strict'

import {
  AccountRequiredError,
  InvalidTokenError,
  MaximumFeeExceededError,
  NoSuchElementError,
  NotImplementedError,
  ProviderError,
  ProviderRequiredError,
  SwidgeError,
  SwidgeErrorReason,
  SwidgeProtocol,
  ValueError
} from '@tetherto/wdk-wallet/protocols'
import { ProviderErrorReason } from '@tetherto/wdk-wallet'

import NordsternApiClient from './api-client.js'
import { toSupportedChain } from './chains.js'
import { NordsternApprovalError, NordsternInsufficientAllowanceError } from './errors.js'

/** @typedef {import('@tetherto/wdk-wallet').IWalletAccount} IWalletAccount */
/** @typedef {import('@tetherto/wdk-wallet').IWalletAccountReadOnly} IWalletAccountReadOnly */
/** @typedef {import('@tetherto/wdk-wallet').DisposalError} DisposalError */

/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeOptions} SwidgeOptions */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeQuote} SwidgeQuote */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeResult} SwidgeResult */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeFee} SwidgeFee */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeTransaction} SwidgeTransaction */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeProtocolConfig} SwidgeProtocolConfig */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeStatusOptions} SwidgeStatusOptions */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeStatusResult} SwidgeStatusResult */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeSupportedChain} SwidgeSupportedChain */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeSupportedToken} SwidgeSupportedToken */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeSupportedTokensOptions} SwidgeSupportedTokensOptions */

/** @typedef {import('./api-client.js').NordsternRoute} NordsternRoute */
/** @typedef {import('./errors.js').NordsternNoRouteError} NordsternNoRouteError */

/**
 * An EIP-1193 provider, or any object with an ethers-style `send(method, params)`.
 *
 * @typedef {{ request: (args: { method: string, params?: unknown[] }) => Promise<unknown> } | { send: (method: string, params: unknown[]) => Promise<unknown> }} NordsternRpcProvider
 */

/**
 * The configuration of the Nordstern swidge protocol.
 *
 * @typedef {Object} NordsternProtocolConfig
 * @property {number | bigint | string} [chainId] - The EVM chain id to swap on. If omitted, it is read from the provider (`eth_chainId`).
 * @property {string | NordsternRpcProvider} [provider] - A JSON-RPC URL or provider, used to price gas and look up transactions. Defaults to the account's provider.
 * @property {number} [defaultSlippage] - The default slippage tolerance as a decimal (e.g. 0.005 for 0.5%). Default: 0.005.
 * @property {number} [convenienceFee] - An optional fee charged to the user on top of the swap, as a decimal of the output (e.g. 0.005 for 0.5%). At most 0.1. 80% goes to `convenienceFeeRecipient`, 20% to Nordstern.
 * @property {string} [convenienceFeeRecipient] - The address that receives the integrator's share of the convenience fee. Required when `convenienceFee` is greater than 0.
 * @property {number | bigint} [maxNetworkFeeBps] - The maximum network (gas) fee, in basis points of the input amount.
 * @property {number | bigint} [maxProtocolFeeBps] - The maximum protocol fee, in basis points of the input amount.
 * @property {string} [baseUrl] - The Nordstern API base URL. Default: 'https://api.nordstern.finance'.
 * @property {string} [referrer] - The Referer header sent to the Nordstern API, which identifies the integrator. Default: 'https://wdk.tether.io'.
 * @property {string} [apiKey] - An optional Nordstern API key. Requests with a key get the project's own rate limit instead of the shared keyless limits.
 * @property {number} [timeout] - The Nordstern API request timeout, in milliseconds. Default: 20000.
 * @property {number} [approvalTimeout] - How long to wait for an approval to be mined before the swap, in milliseconds. Default: 120000.
 * @property {boolean} [skipApproval] - Never send ERC-20 approvals; for apps that manage the Guard Contract's allowance themselves. If the allowance is too low, `swidge` throws `NordsternInsufficientAllowanceError` without sending anything. Default: false.
 */

/** The address the Nordstern API uses for the chain's native token. */
export const NATIVE_TOKEN = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE'

/** The recipient used for quotes when neither a recipient nor an account is given. Quotes do not depend on it. */
export const QUOTE_RECIPIENT_PLACEHOLDER = '0x000000000000000000000000000000000000dEaD'

const NATIVE_TOKEN_ALIASES = new Set([
  'native',
  '0x0000000000000000000000000000000000000000',
  NATIVE_TOKEN.toLowerCase()
])

const USDT_ETHEREUM = '0xdac17f958d2ee523a2206206994597c13d831ec7'

const DEFAULT_SLIPPAGE = 0.005
const MAX_CONVENIENCE_FEE = 0.1
const DEFAULT_APPROVAL_TIMEOUT = 120_000
const RECEIPT_POLL_INTERVAL = 2_000

/** Nordstern's share of a convenience fee, in percent. */
const NORDSTERN_CONVENIENCE_FEE_SHARE = 20n

// Millionths, so fractional bps caps work with bigint math.
/** Scale applied to basis points in fee-limit comparisons. */
const BPS_SCALE = 1_000_000n
const BPS_DENOMINATOR = 10_000n * BPS_SCALE

const ADDRESS_REGEX = /^0x[0-9a-fA-F]{40}$/
const TX_HASH_REGEX = /^0x[0-9a-fA-F]{64}$/

/**
 * WDK swidge protocol for the Nordstern DEX aggregator.
 *
 * Supports same-chain, exact-in token swaps on every EVM chain Nordstern serves. Routes are split
 * across all indexed liquidity, simulated before they are returned, and executed through the
 * Nordstern Guard Contract, which enforces the minimum output on-chain.
 *
 * Cross-chain operations (`toChain` other than the source chain) and exact-out swaps
 * (`toTokenAmount`) are not supported and throw a {@link ValueError}.
 */
export default class NordsternProtocol extends SwidgeProtocol {
  // A field, so the declarations keep the Nordstern config type instead of the base one.
  /**
   * The Nordstern protocol configuration.
   *
   * @protected
   * @type {NordsternProtocolConfig}
   */
  _config

  /**
   * Creates a new Nordstern swidge protocol without a wallet account (quotes, discovery, and status when `config.provider` is set).
   *
   * @overload
   * @param {undefined} [account] - The wallet account to use to interact with the protocol.
   * @param {NordsternProtocolConfig} [config] - The Nordstern protocol configuration.
   * @throws {ValueError} If `chainId` is not a positive number.
   * @throws {ValueError} If `defaultSlippage` is not a decimal between 0 and 1.
   * @throws {ValueError} If `convenienceFee` is not a number between 0 and 0.1.
   * @throws {ValueError} If `convenienceFee` is greater than 0 and `convenienceFeeRecipient` is not a valid address.
   * @throws {ValueError} If `maxNetworkFeeBps` or `maxProtocolFeeBps` is not a non-negative number.
   */

  /**
   * Creates a new read-only Nordstern swidge protocol (quotes, status and discovery).
   *
   * @overload
   * @param {IWalletAccountReadOnly} account - The wallet account to use to interact with the protocol.
   * @param {NordsternProtocolConfig} [config] - The Nordstern protocol configuration.
   * @throws {ValueError} If `chainId` is not a positive number.
   * @throws {ValueError} If `defaultSlippage` is not a decimal between 0 and 1.
   * @throws {ValueError} If `convenienceFee` is not a number between 0 and 0.1.
   * @throws {ValueError} If `convenienceFee` is greater than 0 and `convenienceFeeRecipient` is not a valid address.
   * @throws {ValueError} If `maxNetworkFeeBps` or `maxProtocolFeeBps` is not a non-negative number.
   */

  /**
   * Creates a new Nordstern swidge protocol.
   *
   * @overload
   * @param {IWalletAccount} account - The wallet account to use to interact with the protocol.
   * @param {NordsternProtocolConfig} [config] - The Nordstern protocol configuration.
   * @throws {ValueError} If `chainId` is not a positive number.
   * @throws {ValueError} If `defaultSlippage` is not a decimal between 0 and 1.
   * @throws {ValueError} If `convenienceFee` is not a number between 0 and 0.1.
   * @throws {ValueError} If `convenienceFee` is greater than 0 and `convenienceFeeRecipient` is not a valid address.
   * @throws {ValueError} If `maxNetworkFeeBps` or `maxProtocolFeeBps` is not a non-negative number.
   */
  constructor (account, config = {}) {
    super(account, config)

    NordsternProtocol._validateConfig(config)

    this._config = config

    /**
     * The Nordstern API client.
     *
     * @private
     * @type {NordsternApiClient}
     */
    this._api = new NordsternApiClient({
      baseUrl: config.baseUrl,
      referrer: config.referrer,
      apiKey: config.apiKey,
      timeout: config.timeout
    })

    /** @private */
    this._chainId = config.chainId != null ? Number(config.chainId) : undefined

    /** @private */
    this._supportedChains = undefined
  }

  /**
   * Quotes the estimated costs and output of a swidge operation.
   * Returns a non-binding quote; the actual execution is performed by {@link swidge}.
   *
   * Nordstern quotes same-chain, exact-in swaps only.
   * Works without an account. The network fee is included when a provider is available (the
   * account's, or `config.provider`). Without a provider, or when gas cannot be priced, the
   * network fee is left out.
   *
   * @param {SwidgeOptions} options - The swidge options.
   * @returns {Promise<SwidgeQuote>} The quoted swidge details.
   * @throws {ValueError} If the options are not valid.
   * @throws {ValueError} If `toChain` differs from the source chain.
   * @throws {ValueError} If `toTokenAmount` is set (exact-out).
   * @throws {ValueError} If no chain id is configured and no provider is available.
   * @throws {ValueError} If no chain id is configured and `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
   * @throws {ValueError} If the Nordstern API rejects the request parameters.
   * @throws {ValueError} If the Nordstern API does not serve the chain.
   * @throws {InvalidTokenError} If the from or to token is not a valid address.
   * @throws {ProviderError} If the Nordstern API fails, or the RPC provider fails to return the chain id.
   * @throws {NordsternNoRouteError} If no route is found (reason `NO_ROUTE`).
   * @throws {SwidgeError} If `minAmountOut` is above the best route's guaranteed output (reason `COULD_NOT_MET_THRESHOLD`).
   */
  async quoteSwidge (options) {
    const chainId = await this._getChainId()

    this._validateOptions(options, chainId)

    const recipient = options.recipient ??
      (this._account ? await this._account.getAddress() : QUOTE_RECIPIENT_PLACEHOLDER)

    const route = await this._fetchRoute(chainId, options, recipient)

    let networkFee = null

    try {
      networkFee = await this._estimateNetworkFee(route)
    } catch {
      // A quote does not fail because gas could not be priced; the network fee is left out.
    }

    return {
      fromTokenAmount: BigInt(route.fromAmount),
      toTokenAmount: BigInt(route.toAmount),
      toTokenAmountMin: NordsternProtocol._getMinToAmount(route),
      fees: this._mapFees(route, chainId, networkFee)
    }
  }

  /**
   * Executes a swidge operation.
   *
   * Nordstern executes same-chain, exact-in swaps only.
   * If the input is an ERC-20 token and the Guard Contract's allowance is too low, the method first
   * approves exactly the input amount and waits for the approval to be mined, then fetches a fresh
   * route and sends the swap. Fee limits are checked before the approval and again before the swap.
   * With `skipApproval`, no approval is sent; a too-low allowance throws before anything is sent.
   * An error thrown after an approval was sent carries `transactions`, the transactions sent so far.
   *
   * @param {SwidgeOptions} options - The swidge options.
   * @param {SwidgeProtocolConfig} [config] - Per-call overrides of `maxNetworkFeeBps` and `maxProtocolFeeBps`.
   * @returns {Promise<SwidgeResult>} The swidge execution result. Its id is `'<chainId>:<swapTxHash>'`.
   * @throws {AccountRequiredError} If the protocol was not created with a full wallet account.
   * @throws {ValueError} If the options are not valid.
   * @throws {ValueError} If `toChain` differs from the source chain.
   * @throws {ValueError} If `toTokenAmount` is set (exact-out).
   * @throws {ValueError} If no chain id is configured and no provider is available.
   * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
   * @throws {ValueError} If the Nordstern API rejects the request parameters.
   * @throws {ValueError} If the Nordstern API does not serve the chain.
   * @throws {ValueError} If an approval is needed and the wallet account cannot approve ERC-20 tokens.
   * @throws {InvalidTokenError} If the from or to token is not a valid address.
   * @throws {ProviderError} If the Nordstern API or the RPC provider fails.
   * @throws {ProviderRequiredError} If the wallet account is not connected to a provider.
   * @throws {DisposalError} If the wallet account has been disposed.
   * @throws {MaximumFeeExceededError} If the approval or swap transaction costs more than the wallet account's `transactionMaxFee`.
   * @throws {MaximumFeeExceededError} If a fee exceeds `maxNetworkFeeBps` or `maxProtocolFeeBps`.
   * @throws {MaximumFeeExceededError} If the network fee cannot be estimated or converted, so `maxNetworkFeeBps` cannot be checked.
   * @throws {NordsternNoRouteError} If no route is found (reason `NO_ROUTE`).
   * @throws {SwidgeError} If `minAmountOut` is above the best route's guaranteed output (reason `COULD_NOT_MET_THRESHOLD`).
   * @throws {NordsternApprovalError} If the approval reverts or is dropped.
   * @throws {NordsternApprovalError} If the approval is not mined within `approvalTimeout`.
   * @throws {NordsternInsufficientAllowanceError} If `skipApproval` is set and the allowance is too low.
   */
  async swidge (options, config = {}) {
    if (!this._account || typeof this._account.sendTransaction !== 'function') {
      throw new AccountRequiredError('Executing a Nordstern swap requires a full wallet account; this protocol was created with a read-only account or none.')
    }

    const chainId = await this._getChainId()

    this._validateOptions(options, chainId)

    const limits = { ...this._config, ...config }
    const address = await this._account.getAddress()
    const recipient = options.recipient ?? address

    /** @type {SwidgeTransaction[]} */
    const transactions = []

    let route
    let networkFee
    let hash

    try {
      route = await this._fetchRoute(chainId, options, recipient)

      if (!NordsternProtocol._isNative(route.src)) {
        const spender = route.tx.to
        const amount = BigInt(route.fromAmount)
        const allowance = await this._getAllowance(route.src, spender, address)

        if (allowance < amount && this._config.skipApproval) {
          throw new NordsternInsufficientAllowanceError(
            `The allowance for ${spender} is ${allowance}, but the swap needs ${amount}. Approve the input token first, or unset skipApproval.`,
            { spender, allowance, required: amount }
          )
        }

        if (allowance < amount) {
          // Do not spend gas on an approval for a swap the fee limits would reject anyway.
          await this._assertFeeLimits(route, chainId, await this._estimateNetworkFee(route), limits)

          if (typeof this._account.approve !== 'function') {
            throw new ValueError('The wallet account cannot approve ERC-20 tokens, which this swap requires.')
          }

          // USDT on Ethereum rejects changing a non-zero allowance to another non-zero value.
          if (chainId === 1 && route.src.toLowerCase() === USDT_ETHEREUM && allowance > 0n) {
            const reset = await this._account.approve({ token: route.src, spender, amount: 0n })
            transactions.push({ hash: reset.hash, chain: chainId, type: 'approval' })
            await this._waitForApproval(reset.hash)
          }

          const approval = await this._account.approve({ token: route.src, spender, amount })
          transactions.push({ hash: approval.hash, chain: chainId, type: 'approval' })
          await this._waitForApproval(approval.hash)

          // The approval took at least a block; refresh the route so the swap is not stale.
          route = await this._fetchRoute(chainId, options, recipient)
        }
      }

      networkFee = await this._estimateNetworkFee(route)

      await this._assertFeeLimits(route, chainId, networkFee, limits)

      const sent = await this._account.sendTransaction({
        to: route.tx.to,
        data: route.tx.data,
        value: BigInt(route.tx.value ?? 0)
      })

      hash = sent.hash
    } catch (error) {
      // Keep the approvals already on-chain visible to the caller.
      if (transactions.length > 0 && error instanceof Error) error.transactions = [...transactions]
      throw error
    }

    transactions.push({ hash, chain: chainId, type: 'source' })

    return {
      id: `${chainId}:${hash}`,
      hash,
      fees: this._mapFees(route, chainId, networkFee),
      transactions,
      fromTokenAmount: BigInt(route.fromAmount),
      toTokenAmount: BigInt(route.toAmount),
      toTokenAmountMin: NordsternProtocol._getMinToAmount(route)
    }
  }

  /**
   * Retrieves the current status of an in-flight swidge.
   *
   * A Nordstern swap is a single same-chain transaction, so the status is read from the chain:
   * `pending` until it is mined, then `completed` (output delivered) or `failed` (reverted, or dropped when the wallet account reports it).
   *
   * @param {string} id - The id returned by {@link swidge} (`'<chainId>:<txHash>'`), or a bare transaction hash.
   * @param {SwidgeStatusOptions} [options] - `fromChain` is used when `id` is a bare transaction hash.
   * @returns {Promise<SwidgeStatusResult>} The current status.
   * @throws {ValueError} If the id is not valid.
   * @throws {ValueError} If the id, or `options.fromChain` for a bare hash, names another chain than this protocol's.
   * @throws {ValueError} If no chain id is configured and no provider is available.
   * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
   * @throws {ProviderError} If the RPC provider fails to return the transaction or the chain id.
   * @throws {NoSuchElementError} If the network has no transaction with this hash.
   * @throws {ProviderRequiredError} If the wallet account is not connected to a provider.
   * @throws {ProviderRequiredError} If `config.chainId` is set and neither a wallet account nor `config.provider` is given.
   */
  async getSwidgeStatus (id, options = {}) {
    if (typeof id !== 'string' || id.length === 0) {
      throw new ValueError('Invalid swidge id: expected \'<chainId>:<txHash>\' or a transaction hash.')
    }

    const separator = id.indexOf(':')
    const hash = separator === -1 ? id : id.slice(separator + 1)
    const idChain = separator === -1 ? options.fromChain : id.slice(0, separator)

    if (!TX_HASH_REGEX.test(hash)) {
      throw new ValueError(`Invalid transaction hash in swidge id: '${hash}'.`)
    }

    const chainId = await this._getChainId()

    if (idChain != null && Number(idChain) !== chainId) {
      throw new ValueError(`Swidge id '${id}' is on chain ${idChain}, but this protocol is bound to chain ${chainId}.`)
    }

    /** @type {SwidgeTransaction[]} */
    const transactions = [{ hash, chain: chainId, type: 'source' }]

    if (this._account && typeof this._account.getTransaction === 'function') {
      // Throws NoSuchElementError when the network has no such transaction.
      const transaction = await this._account.getTransaction(hash)

      if (transaction.finality === 'pending') return { status: 'pending', transactions }
      if (transaction.finality === 'dropped') return { status: 'failed', transactions }

      return { status: transaction.success ? 'completed' : 'failed', transactions }
    }

    const receipt = await this._rpc('eth_getTransactionReceipt', [hash])

    if (receipt) {
      return { status: BigInt(receipt.status) === 1n ? 'completed' : 'failed', transactions }
    }

    const transaction = await this._rpc('eth_getTransactionByHash', [hash])

    if (!transaction) {
      throw new NoSuchElementError(`No transaction found for '${hash}'.`)
    }

    return { status: 'pending', transactions }
  }

  /**
   * Retrieves the chains supported by the provider for swidge operations.
   *
   * The list is fetched from the Nordstern API and cached per instance.
   *
   * @returns {Promise<SwidgeSupportedChain[]>} The supported chains.
   * @throws {ProviderError} If the Nordstern API cannot be reached or fails.
   * @throws {ValueError} If the Nordstern API rejects the request.
   */
  async getSupportedChains () {
    if (!this._supportedChains) {
      const raw = await this._api.getChains()

      this._supportedChains = Object.values(raw)
        .map(toSupportedChain)
        .sort((a, b) => a.name.localeCompare(b.name))
    }

    return this._supportedChains.map(chain => ({ ...chain }))
  }

  /**
   * Retrieves the tokens supported by the provider for swidge operations.
   *
   * Not implemented: Nordstern routes any token with indexed liquidity by its address and has no
   * token list. Pass token addresses directly to {@link quoteSwidge} and {@link swidge}.
   *
   * @param {SwidgeSupportedTokensOptions} [options] - Optional filters for chain- or route-scoped token discovery. Ignored: Nordstern has no token list.
   * @returns {Promise<SwidgeSupportedToken[]>} Never returns.
   * @throws {NotImplementedError} Always: Nordstern has no token list.
   */
  async getSupportedTokens (options) {
    throw new NotImplementedError('getSupportedTokens(options)')
  }

  /**
   * Validates the options of a quote or swap.
   *
   * @protected
   * @param {SwidgeOptions} options - The swidge options.
   * @param {number} chainId - The chain id the protocol is bound to.
   * @returns {void} Returns normally when the options are valid.
   * @throws {ValueError} If the options are not valid.
   * @throws {ValueError} If `toChain` differs from `chainId`.
   * @throws {ValueError} If `toTokenAmount` is set (exact-out).
   */
  _validateOptions (options, chainId) {
    if (!options || typeof options !== 'object') {
      throw new ValueError('Swidge options are required.')
    }

    if (options.toChain != null && Number(options.toChain) !== chainId) {
      throw new ValueError(`Nordstern only supports same-chain swaps: toChain (${options.toChain}) must equal the source chain (${chainId}).`)
    }

    if (options.toTokenAmount != null) {
      throw new ValueError('Nordstern only supports exact-in swaps: pass fromTokenAmount instead of toTokenAmount.')
    }

    if (options.fromTokenAmount == null) {
      throw new ValueError('fromTokenAmount is required.')
    }

    if (NordsternProtocol._toBigInt(options.fromTokenAmount, 'fromTokenAmount') <= 0n) {
      throw new ValueError('fromTokenAmount must be greater than zero.')
    }

    if (options.recipient != null && !ADDRESS_REGEX.test(options.recipient)) {
      throw new ValueError(`Invalid recipient address: '${options.recipient}'.`)
    }

    if (options.slippage != null) {
      NordsternProtocol._validateSlippage(options.slippage, 'slippage')
    }

    if (options.minAmountOut != null) {
      NordsternProtocol._toBigInt(options.minAmountOut, 'minAmountOut')
    }
  }

  /**
   * Fetches a route, tightening the slippage if needed so the on-chain minimum meets `minAmountOut`.
   *
   * @protected
   * @param {number} chainId - The chain to swap on.
   * @param {SwidgeOptions} options - The swidge options.
   * @param {string} recipient - The address that receives the output.
   * @returns {Promise<NordsternRoute>} The best route, whose on-chain minimum meets `minAmountOut` when it is set.
   * @throws {InvalidTokenError} If the from or to token is not a valid address.
   * @throws {ValueError} If the Nordstern API rejects the request parameters.
   * @throws {ValueError} If the Nordstern API does not serve the chain.
   * @throws {ProviderError} If the Nordstern API cannot be reached or fails.
   * @throws {NordsternNoRouteError} If no route is found (reason `NO_ROUTE`).
   * @throws {SwidgeError} If `minAmountOut` is above the best route's guaranteed output (reason `COULD_NOT_MET_THRESHOLD`).
   */
  async _fetchRoute (chainId, options, recipient) {
    const params = {
      src: NordsternProtocol._normalizeToken(options.fromToken, 'fromToken'),
      dst: NordsternProtocol._normalizeToken(options.toToken, 'toToken'),
      amount: BigInt(options.fromTokenAmount).toString(),
      recipient
    }

    if (this._config.convenienceFee) {
      params.convenienceFee = NordsternProtocol._toPercent(this._config.convenienceFee)
      params.convenienceFeeRecipient = this._config.convenienceFeeRecipient
    }

    const slippage = options.slippage ?? this._config.defaultSlippage ?? DEFAULT_SLIPPAGE

    let route = await this._api.getRoute(chainId, { ...params, slippage: NordsternProtocol._toPercent(slippage) })

    if (options.minAmountOut == null) return route

    const minAmountOut = BigInt(options.minAmountOut)

    if (NordsternProtocol._getMinToAmount(route) >= minAmountOut) return route

    const toAmount = BigInt(route.toAmount)

    if (toAmount < minAmountOut) {
      throw new SwidgeError(
        `The best route returns ${toAmount}, below minAmountOut (${minAmountOut}).`,
        { reason: SwidgeErrorReason.COULD_NOT_MET_THRESHOLD }
      )
    }

    // The largest slippage whose on-chain minimum still meets minAmountOut, rounded down to 1e-6.
    const tightened = Number((toAmount - minAmountOut) * 1_000_000n / toAmount) / 1_000_000

    route = await this._api.getRoute(chainId, { ...params, slippage: NordsternProtocol._toPercent(tightened) })

    if (NordsternProtocol._getMinToAmount(route) < minAmountOut) {
      throw new SwidgeError(
        `The route's guaranteed minimum (${NordsternProtocol._getMinToAmount(route)}) is below minAmountOut (${minAmountOut}).`,
        { reason: SwidgeErrorReason.COULD_NOT_MET_THRESHOLD }
      )
    }

    return route
  }

  /**
   * Maps a route to the itemised swidge fees.
   *
   * - `network`: gas, `gasEstimate × eth_gasPrice`, in the native token (left out when it cannot be priced).
   * - `protocol`: Nordstern's 20% share of the convenience fee, or zero without one, in the output token.
   * - `affiliate`: the integrator's 80% share of the convenience fee, in the output token.
   *
   * @protected
   * @param {NordsternRoute} route - The route returned by the Nordstern API.
   * @param {number} chainId - The chain the fees are paid on.
   * @param {bigint | null} networkFee - The network fee in wei, or null if unknown.
   * @returns {SwidgeFee[]} The `network` (when known), `protocol` and, with a convenience fee, `affiliate` fees.
   */
  _mapFees (route, chainId, networkFee) {
    /** @type {SwidgeFee[]} */
    const fees = []

    if (networkFee != null) {
      fees.push({
        type: 'network',
        amount: networkFee,
        token: NATIVE_TOKEN,
        chain: chainId,
        included: false,
        description: 'Estimated gas cost of the swap transaction, paid in the native token.'
      })
    }

    const convenienceFee = BigInt(route.convenienceFeeAmount ?? 0)
    const nordsternShare = convenienceFee * NORDSTERN_CONVENIENCE_FEE_SHARE / 100n

    fees.push({
      type: 'protocol',
      amount: nordsternShare,
      token: route.dst,
      chain: chainId,
      included: true,
      description: convenienceFee > 0n
        ? 'Nordstern\'s 20% share of the convenience fee, already deducted from the output.'
        : 'Nordstern charges no protocol fee.'
    })

    if (convenienceFee > 0n) {
      fees.push({
        type: 'affiliate',
        amount: convenienceFee - nordsternShare,
        token: route.dst,
        chain: chainId,
        included: true,
        description: 'Convenience fee paid to the integrator\'s fee recipient, already deducted from the output.'
      })
    }

    return fees
  }

  /**
   * Checks the network and protocol fees against the configured limits, in basis points of the input.
   *
   * The protocol fee is in the output token, so it is compared with the gross output. The network
   * fee is in the native token: it is compared directly when the input or output is the native
   * token, and otherwise converted with Nordstern USD prices. When a needed conversion is not
   * available the swap is rejected.
   *
   * @protected
   * @param {NordsternRoute} route - The route returned by the Nordstern API.
   * @param {number} chainId - The chain the fees are paid on.
   * @param {bigint | null} networkFee - The network fee in wei, or null if unknown.
   * @param {SwidgeProtocolConfig} limits - The `maxNetworkFeeBps` and `maxProtocolFeeBps` limits to enforce.
   * @returns {Promise<void>} Resolves when both fees are within their limits.
   * @throws {MaximumFeeExceededError} If a fee exceeds its limit.
   * @throws {MaximumFeeExceededError} If the network fee cannot be estimated or converted, so `maxNetworkFeeBps` cannot be checked.
   */
  async _assertFeeLimits (route, chainId, networkFee, limits) {
    const { maxNetworkFeeBps, maxProtocolFeeBps } = limits

    const fromAmount = BigInt(route.fromAmount)
    const convenienceFee = BigInt(route.convenienceFeeAmount ?? 0)
    const grossOutput = BigInt(route.toAmount) + convenienceFee

    if (maxProtocolFeeBps != null) {
      const protocolFee = convenienceFee * NORDSTERN_CONVENIENCE_FEE_SHARE / 100n

      if (NordsternProtocol._exceedsBps(protocolFee, grossOutput, maxProtocolFeeBps)) {
        throw new MaximumFeeExceededError(`The protocol fee exceeds maxProtocolFeeBps (${maxProtocolFeeBps}).`)
      }
    }

    if (maxNetworkFeeBps == null) return

    if (networkFee == null) {
      throw new MaximumFeeExceededError('The network fee could not be estimated, so maxNetworkFeeBps cannot be checked.')
    }

    if (NordsternProtocol._isNative(route.src)) {
      if (NordsternProtocol._exceedsBps(networkFee, fromAmount, maxNetworkFeeBps)) {
        throw new MaximumFeeExceededError(`The network fee exceeds maxNetworkFeeBps (${maxNetworkFeeBps}).`)
      }

      return
    }

    if (NordsternProtocol._isNative(route.dst)) {
      if (NordsternProtocol._exceedsBps(networkFee, grossOutput, maxNetworkFeeBps)) {
        throw new MaximumFeeExceededError(`The network fee exceeds maxNetworkFeeBps (${maxNetworkFeeBps}).`)
      }

      return
    }

    let ratio

    try {
      const [prices, decimals] = await Promise.all([
        this._api.getPrices(chainId, [NATIVE_TOKEN, route.src]),
        this._getDecimals(route.src)
      ])

      const nativePrice = NordsternProtocol._lookupPrice(prices, NATIVE_TOKEN)
      const inputPrice = NordsternProtocol._lookupPrice(prices, route.src)

      if (!(nativePrice > 0) || !(inputPrice > 0)) throw new Error('missing price')

      const feeUsd = Number(networkFee) / 1e18 * nativePrice
      const inputUsd = Number(fromAmount) / 10 ** decimals * inputPrice

      ratio = feeUsd / inputUsd
    } catch (error) {
      throw new MaximumFeeExceededError('The network fee could not be converted into the input token, so maxNetworkFeeBps cannot be checked.', { cause: error })
    }

    if (ratio * 10_000 > Number(maxNetworkFeeBps)) {
      throw new MaximumFeeExceededError(`The network fee exceeds maxNetworkFeeBps (${maxNetworkFeeBps}).`)
    }
  }

  /**
   * Estimates the network fee of a route: its gas estimate times the current gas price.
   *
   * @protected
   * @param {NordsternRoute} route - The route returned by the Nordstern API.
   * @returns {Promise<bigint | null>} The fee in wei, or null when no provider is available.
   * @throws {ProviderError} If the gas price request fails.
   * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
   */
  async _estimateNetworkFee (route) {
    if (!this._getProvider()) return null

    const gasPrice = BigInt(await this._rpc('eth_gasPrice', []))

    return BigInt(route.gasEstimate) * gasPrice
  }

  /**
   * Returns the ERC-20 allowance of an owner towards a spender.
   *
   * @protected
   * @param {string} token - The ERC-20 token's contract address.
   * @param {string} spender - The address allowed to spend the tokens.
   * @param {string} owner - The address that holds the tokens.
   * @returns {Promise<bigint>} The allowance, in the token's base units.
   * @throws {ProviderRequiredError} If the wallet account's `getAllowance` needs a provider and the account is not connected to one.
   * @throws {ProviderRequiredError} If the wallet account has no `getAllowance` and no RPC provider is available.
   * @throws {ProviderError} If the allowance request fails.
   * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
   */
  async _getAllowance (token, spender, owner) {
    if (typeof this._account.getAllowance === 'function') {
      return BigInt(await this._account.getAllowance(token, spender))
    }

    // allowance(address,address)
    const data = '0xdd62ed3e' + NordsternProtocol._encodeAddress(owner) + NordsternProtocol._encodeAddress(spender)
    const result = await this._rpc('eth_call', [{ to: token, data }, 'latest'])

    return BigInt(result)
  }

  /**
   * Returns the decimals of an ERC-20 token.
   *
   * @protected
   * @param {string} token - The ERC-20 token's contract address.
   * @returns {Promise<number>} The number of decimals of the token's base unit.
   * @throws {ProviderRequiredError} If no RPC provider is available.
   * @throws {ProviderError} If the decimals request fails.
   * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
   */
  async _getDecimals (token) {
    // decimals()
    const result = await this._rpc('eth_call', [{ to: token, data: '0x313ce567' }, 'latest'])

    return Number(BigInt(result))
  }

  /**
   * Waits until an approval transaction is mined and checks that it succeeded.
   *
   * @protected
   * @param {string} hash - The approval transaction hash.
   * @returns {Promise<void>} Resolves once the approval is mined and succeeded.
   * @throws {NordsternApprovalError} If the approval reverted or was dropped.
   * @throws {NordsternApprovalError} If the approval is not mined within `approvalTimeout`.
   * @throws {ProviderRequiredError} If no provider is available to read the approval's status.
   * @throws {ProviderError} If a request for the approval's status fails.
   * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
   */
  async _waitForApproval (hash) {
    const timeout = this._config.approvalTimeout ?? DEFAULT_APPROVAL_TIMEOUT

    if (typeof this._account.waitForTransaction === 'function') {
      let transaction

      try {
        transaction = await this._account.waitForTransaction(hash, { timeout })
      } catch (error) {
        // Matched by name, since the wallet module may bring its own copy of @tetherto/wdk-wallet.
        if (error?.name !== 'TimeoutError') throw error

        throw new NordsternApprovalError(`The approval transaction '${hash}' was not mined within ${timeout} ms.`, { cause: error })
      }

      if (transaction.finality === 'dropped' || transaction.success === false) {
        throw new NordsternApprovalError(`The approval transaction '${hash}' failed.`)
      }

      return
    }

    const deadline = Date.now() + timeout

    while (true) {
      const receipt = await this._rpc('eth_getTransactionReceipt', [hash])

      if (receipt) {
        if (BigInt(receipt.status) !== 1n) {
          throw new NordsternApprovalError(`The approval transaction '${hash}' reverted.`)
        }

        return
      }

      if (Date.now() >= deadline) {
        throw new NordsternApprovalError(`The approval transaction '${hash}' was not mined within ${timeout} ms.`)
      }

      await new Promise(resolve => setTimeout(resolve, RECEIPT_POLL_INTERVAL))
    }
  }

  /**
   * Returns the chain id: the configured one, or the provider's.
   *
   * @protected
   * @returns {Promise<number>} The EVM chain id the protocol swaps on.
   * @throws {ValueError} If no chain id is configured and no provider is available.
   * @throws {ProviderError} If the chain id request fails.
   * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
   */
  async _getChainId () {
    if (this._chainId === undefined) {
      if (!this._getProvider()) {
        throw new ValueError('Set config.chainId, or create the protocol with an account connected to a provider.')
      }

      this._chainId = Number(BigInt(await this._rpc('eth_chainId', [])))
    }

    return this._chainId
  }

  /** @private */
  _getProvider () {
    return this._config.provider ?? this._account?._provider
  }

  /**
   * Sends a JSON-RPC request to the configured provider, or else the account's.
   *
   * @protected
   * @param {string} method - The JSON-RPC method, e.g. `eth_call`.
   * @param {unknown[]} params - The JSON-RPC parameters of the method.
   * @returns {Promise<any>} The JSON-RPC `result` field of the response.
   * @throws {ProviderRequiredError} If no provider is available.
   * @throws {ProviderError} If a request to a JSON-RPC URL fails or returns an error. Errors of EIP-1193 or `send` providers are passed through.
   * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
   */
  async _rpc (method, params) {
    const provider = this._getProvider()

    if (!provider) {
      throw new ProviderRequiredError(`'${method}' needs an RPC provider: pass config.provider or an account connected to a provider.`)
    }

    if (typeof provider === 'string') {
      let body

      try {
        const response = await (globalThis.fetch)(provider, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
        })

        body = await response.json()
      } catch (error) {
        throw new ProviderError(`The RPC request '${method}' failed: ${error?.message ?? error}`, { reason: ProviderErrorReason.NETWORK_ERROR, cause: error })
      }

      if (body?.error) {
        throw new ProviderError(`The RPC request '${method}' failed: ${body.error.message ?? 'unknown error'}`, { reason: ProviderErrorReason.INTERNAL_SERVER_ERROR })
      }

      return body?.result
    }

    if (typeof provider.request === 'function') {
      return await provider.request({ method, params })
    }

    if (typeof provider.send === 'function') {
      return await provider.send(method, params)
    }

    throw new ValueError('config.provider must be a JSON-RPC URL, an EIP-1193 provider, or expose send(method, params).')
  }

  /** @private */
  static _validateConfig (config) {
    if (config.chainId != null && !(Number(config.chainId) > 0)) {
      throw new ValueError(`Invalid chainId: '${config.chainId}'.`)
    }

    if (config.defaultSlippage != null) {
      NordsternProtocol._validateSlippage(config.defaultSlippage, 'defaultSlippage')
    }

    if (config.convenienceFee != null) {
      const fee = config.convenienceFee

      if (typeof fee !== 'number' || !Number.isFinite(fee) || fee < 0 || fee > MAX_CONVENIENCE_FEE) {
        throw new ValueError(`convenienceFee must be a number between 0 and ${MAX_CONVENIENCE_FEE} (10%).`)
      }

      if (fee > 0 && !ADDRESS_REGEX.test(config.convenienceFeeRecipient ?? '')) {
        throw new ValueError('convenienceFeeRecipient must be a valid address when convenienceFee is set.')
      }
    }

    for (const key of ['maxNetworkFeeBps', 'maxProtocolFeeBps']) {
      if (config[key] != null && !(Number(config[key]) >= 0)) {
        throw new ValueError(`${key} must be a non-negative number.`)
      }
    }
  }

  /** @private */
  static _validateSlippage (slippage, name) {
    if (typeof slippage !== 'number' || !Number.isFinite(slippage) || slippage < 0 || slippage >= 1) {
      throw new ValueError(`${name} must be a decimal between 0 and 1 (e.g. 0.005 for 0.5%).`)
    }
  }

  /** @private */
  static _normalizeToken (token, name) {
    if (typeof token !== 'string') {
      throw new InvalidTokenError(`${name} is required.`)
    }

    if (NATIVE_TOKEN_ALIASES.has(token.toLowerCase())) return NATIVE_TOKEN

    if (!ADDRESS_REGEX.test(token)) {
      throw new InvalidTokenError(`${name} is not a valid token address: '${token}'.`)
    }

    return token
  }

  /** @private */
  static _isNative (token) {
    return typeof token === 'string' && NATIVE_TOKEN_ALIASES.has(token.toLowerCase())
  }

  /** @private */
  static _toBigInt (value, name) {
    try {
      return BigInt(value)
    } catch {
      throw new ValueError(`${name} must be an integer amount in base units.`)
    }
  }

  /**
   * Converts a decimal fraction to the percent string the Nordstern API expects.
   *
   * @private
   */
  static _toPercent (fraction) {
    return String(Number((fraction * 100).toFixed(6)))
  }

  /** @private */
  static _getMinToAmount (route) {
    if (route.minToAmount != null) return BigInt(route.minToAmount)

    return BigInt(route.toAmount)
  }

  /**
   * True if amount / base is above maxBps basis points.
   *
   * @private
   */
  static _exceedsBps (amount, base, maxBps) {
    if (base <= 0n) return amount > 0n

    const scaledMax = BigInt(Math.floor(Number(maxBps) * Number(BPS_SCALE)))

    return amount * BPS_DENOMINATOR > scaledMax * base
  }

  /** @private */
  static _lookupPrice (prices, token) {
    const key = Object.keys(prices).find(k => k.toLowerCase() === token.toLowerCase())

    return key === undefined ? null : prices[key]
  }

  /** @private */
  static _encodeAddress (address) {
    return address.toLowerCase().replace(/^0x/, '').padStart(64, '0')
  }
}
