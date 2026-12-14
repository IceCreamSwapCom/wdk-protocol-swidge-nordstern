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

import { ProviderError, ProviderErrorReason, ValueError } from '@tetherto/wdk-wallet'

import { NordsternNoRouteError } from './errors.js'

/** The public Nordstern API. */
export const DEFAULT_BASE_URL = 'https://api.nordstern.finance'

/** The value sent in the Referer header, so Nordstern can attribute WDK traffic. */
export const DEFAULT_REFERRER = 'https://wdk.tether.io'

/** The default request timeout, in milliseconds. */
export const DEFAULT_TIMEOUT = 20_000

/**
 * The transaction of a Nordstern route.
 *
 * @typedef {Object} NordsternTx
 * @property {string} to - The Nordstern Guard Contract (also the ERC-20 spender).
 * @property {string} data - The calldata, to be sent as-is.
 * @property {string} value - The native value in wei, as a decimal string.
 */

/**
 * A swap route returned by the Nordstern API.
 *
 * @typedef {Object} NordsternRoute
 * @property {string} src - The input token.
 * @property {string} dst - The output token.
 * @property {string} fromAmount - The input amount, in base units.
 * @property {string} toAmount - The expected output amount, after any convenience fee.
 * @property {string} [minToAmount] - The minimum output amount the transaction enforces on-chain.
 * @property {string} gasEstimate - The estimated gas units of the transaction.
 * @property {number} [simulationBlock] - The block the route was simulated at.
 * @property {number} [convenienceFee] - The convenience fee in percent, when one was requested.
 * @property {string} [convenienceFeeAmount] - The whole convenience fee in output token base units, already deducted from toAmount.
 * @property {NordsternTx} tx - The transaction to send.
 */

/**
 * A chain as returned by the Nordstern chains endpoint.
 *
 * @typedef {Object} NordsternRawChain
 * @property {string | number} ChainID - The chain id.
 * @property {string} ChainName - The chain's API name (e.g. 'base').
 * @property {string} [RouterAddress] - The Guard Contract address on that chain.
 */

/**
 * The configuration of the Nordstern API client.
 *
 * @typedef {Object} NordsternApiClientConfig
 * @property {string} [baseUrl] - The API base URL (default: 'https://api.nordstern.finance').
 * @property {string} [referrer] - The Referer header value (default: 'https://wdk.tether.io').
 * @property {string} [apiKey] - A Nordstern API key, sent as a Bearer token.
 * @property {number} [timeout] - The request timeout, in milliseconds (default: 20,000).
 * @property {typeof fetch} [fetch] - A fetch implementation (defaults to the global fetch).
 */

/**
 * A minimal client for the Nordstern HTTP API.
 */
export default class NordsternApiClient {
  /**
   * Creates a new API client.
   *
   * @param {NordsternApiClientConfig} [config] - The client configuration.
   */
  constructor (config = {}) {
    /** @private */
    this._baseUrl = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '')

    /** @private */
    this._referrer = config.referrer ?? DEFAULT_REFERRER

    /** @private */
    this._apiKey = config.apiKey

    /** @private */
    this._timeout = config.timeout ?? DEFAULT_TIMEOUT

    /** @private */
    this._fetch = config.fetch
  }

  /**
   * Requests the best route for a same-chain swap.
   *
   * @param {number} chainId - The chain to swap on.
   * @param {Record<string, string>} params - The query parameters (src, dst, amount, recipient, slippage, ...).
   * @returns {Promise<NordsternRoute>} The best route for the swap.
   * @throws {ProviderError} If the API cannot be reached, times out, rejects the API key, rate limits the request or fails.
   * @throws {ValueError} If the API rejects the parameters or does not serve the chain.
   * @throws {NordsternNoRouteError} If no route is found.
   */
  async getRoute (chainId, params) {
    return await this._get(`/aggregator/${chainId}`, params)
  }

  /**
   * Requests USD prices for tokens on a chain.
   *
   * @param {number} chainId - The chain the tokens are on.
   * @param {string[]} tokens - The token addresses.
   * @returns {Promise<Record<string, number | null>>} The prices, keyed by token address.
   * @throws {ProviderError} If the API cannot be reached, times out, rejects the API key, rate limits the request or fails.
   * @throws {ValueError} If the API rejects the parameters or does not serve the chain.
   */
  async getPrices (chainId, tokens) {
    return await this._get(`/prices/${chainId}`, { token: tokens.join(',') })
  }

  /**
   * Requests the chains Nordstern supports.
   *
   * @returns {Promise<Record<string, NordsternRawChain>>} The chains, keyed by chain id.
   * @throws {ProviderError} If the API cannot be reached, times out, rejects the API key, rate limits the request or fails.
   * @throws {ValueError} If the API rejects the parameters or does not serve the chain.
   */
  async getChains () {
    return await this._get('/chains')
  }

  /** @private */
  async _get (path, query) {
    const search = query ? `?${new URLSearchParams(query)}` : ''
    const url = `${this._baseUrl}${path}${search}`

    const fetchImpl = this._fetch ?? globalThis.fetch

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this._timeout)

    let response

    try {
      response = await fetchImpl(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Referer: this._referrer,
          ...(this._apiKey ? { Authorization: `Bearer ${this._apiKey}` } : {})
        },
        signal: controller.signal
      })
    } catch (error) {
      const timedOut = error?.name === 'AbortError'

      throw new ProviderError(
        timedOut
          ? `The Nordstern API did not respond within ${this._timeout} ms.`
          : `Could not reach the Nordstern API: ${error?.message ?? error}`,
        { reason: timedOut ? ProviderErrorReason.REQUEST_TIMEOUT : ProviderErrorReason.NETWORK_ERROR, cause: error }
      )
    } finally {
      clearTimeout(timer)
    }

    let body = null

    try {
      body = await response.json()
    } catch {
      // Non-JSON body (e.g. the nginx 404 page or a network-level block page).
    }

    if (response.ok) {
      if (body === null) {
        throw new ProviderError('The Nordstern API returned an invalid response.', { reason: ProviderErrorReason.INTERNAL_SERVER_ERROR })
      }

      return body
    }

    const apiMessage = typeof body?.error === 'string' ? body.error : undefined
    const message = apiMessage ?? `The Nordstern API request failed with status ${response.status}.`

    switch (response.status) {
      case 401:
        throw new ProviderError('The Nordstern API rejected the API key: check config.apiKey, or leave it out to send keyless requests.', { reason: ProviderErrorReason.UNAUTHORIZED })
      case 429: {
        const retryAfter = response.headers?.get('Retry-After')
        const wait = retryAfter ? ` Retry after ${retryAfter} s.` : ''
        throw new ProviderError(`The Nordstern API rate limit was reached.${wait} An API key gives your project its own limit.`, { reason: ProviderErrorReason.INTERNAL_SERVER_ERROR })
      }
      case 400:
        throw new ValueError(message)
      case 403:
        // A JSON 403 is a disallowed parameter combination; a non-JSON 403 is a network-level block.
        if (apiMessage) throw new ValueError(apiMessage)
        throw new ProviderError(message, { reason: ProviderErrorReason.FORBIDDEN })
      case 404:
        throw new ValueError(`The Nordstern API does not serve '${path}': the chain is probably not supported.`)
      case 422:
        throw new NordsternNoRouteError(message)
      case 408:
      case 504:
        throw new ProviderError(message, { reason: ProviderErrorReason.REQUEST_TIMEOUT })
      default:
        throw new ProviderError(message, { reason: ProviderErrorReason.INTERNAL_SERVER_ERROR })
    }
  }
}
