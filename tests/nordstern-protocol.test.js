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

import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals'

import {
  AccountRequiredError,
  InvalidTokenError,
  MaximumFeeExceededError,
  NoSuchElementError,
  NotImplementedError,
  ProviderError,
  ProviderRequiredError,
  SwapError,
  SwidgeError,
  SwidgeErrorReason,
  ValueError
} from '@tetherto/wdk-wallet/protocols'
import { TimeoutError } from '@tetherto/wdk-wallet'

import NordsternProtocol, { NATIVE_TOKEN, NordsternApprovalError, NordsternInsufficientAllowanceError, NordsternNoRouteError, QUOTE_RECIPIENT_PLACEHOLDER } from '../index.js'

const CHAIN_ID = 8453
const ADDRESS = '0x1111111111111111111111111111111111111111'
const RECIPIENT = '0x2222222222222222222222222222222222222222'
const FEE_RECIPIENT = '0x3333333333333333333333333333333333333333'
const GUARD = '0xC87De04e2EC1F4282dFF2933A2D58199f688fC3d'
const WETH = '0x4200000000000000000000000000000000000006'
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const DAI = '0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb'
const USDT_ETHEREUM = '0xdAC17F958D2ee523a2206206994597C13D831ec7'
const TX_HASH = '0x' + 'ab'.repeat(32)
const APPROVAL_HASH = '0x' + 'cd'.repeat(32)
const RESET_HASH = '0x' + 'ef'.repeat(32)
const GAS_PRICE = 1_000_000_000n // 1 gwei

function makeRoute (overrides = {}) {
  return {
    src: NATIVE_TOKEN,
    dst: USDC,
    fromAmount: '1000000000000000000',
    toAmount: '3000000000',
    minToAmount: '2985000000',
    gasEstimate: '200000',
    simulationBlock: 100,
    swaps: [{}],
    tx: { to: GUARD, data: '0xdeadbeef', value: '1000000000000000000' },
    ...overrides
  }
}

function jsonResponse (status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (body === undefined) throw new SyntaxError('Unexpected token <')
      return body
    }
  }
}

function makeRpc (overrides = {}) {
  const handlers = {
    eth_gasPrice: () => '0x' + GAS_PRICE.toString(16),
    eth_chainId: () => '0x' + CHAIN_ID.toString(16),
    eth_call: () => '0x' + (18).toString(16).padStart(64, '0'),
    ...overrides
  }

  return jest.fn(async (method, params) => {
    if (!handlers[method]) throw new Error(`unexpected rpc ${method}`)
    return handlers[method](params)
  })
}

function makeAccount (overrides = {}) {
  const send = makeRpc()

  return {
    _provider: { send },
    getAddress: jest.fn(async () => ADDRESS),
    getAllowance: jest.fn(async () => 0n),
    approve: jest.fn(async ({ amount }) => ({ hash: amount === 0n ? RESET_HASH : APPROVAL_HASH, fee: 1n })),
    waitForTransaction: jest.fn(async (hash) => ({ hash, finality: 'confirmed', success: true })),
    getTransaction: jest.fn(async (hash) => ({ hash, finality: 'confirmed', success: true })),
    sendTransaction: jest.fn(async () => ({ hash: TX_HASH, fee: 1n })),
    ...overrides
  }
}

function makeReadOnlyAccount () {
  const { sendTransaction, approve, ...readOnly } = makeAccount()
  return readOnly
}

let fetchMock
let routes
let handlers

function mockApi (extra = {}) {
  handlers = {
    aggregator: () => jsonResponse(200, routes.length > 1 ? routes.shift() : routes[0]),
    prices: () => jsonResponse(200, {}),
    chains: () => jsonResponse(200, {}),
    ...extra
  }

  fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const { pathname } = new URL(url)
    const kind = pathname.split('/')[1]
    if (!handlers[kind]) throw new Error(`unexpected url ${url}`)
    return handlers[kind](url)
  })
}

function aggregatorCalls () {
  return fetchMock.mock.calls
    .map(([url]) => new URL(url))
    .filter(url => url.pathname.startsWith('/aggregator/'))
}

beforeEach(() => {
  routes = [makeRoute()]
  mockApi()
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('NordsternProtocol', () => {
  describe('constructor', () => {
    test('should accept no account', () => {
      expect(() => new NordsternProtocol(undefined, { chainId: CHAIN_ID })).not.toThrow()
    })

    test('should reject a convenience fee above 10%', () => {
      expect(() => new NordsternProtocol(undefined, { chainId: CHAIN_ID, convenienceFee: 0.2, convenienceFeeRecipient: FEE_RECIPIENT }))
        .toThrow(ValueError)
    })

    test('should require a fee recipient with a convenience fee', () => {
      expect(() => new NordsternProtocol(undefined, { chainId: CHAIN_ID, convenienceFee: 0.01 })).toThrow(ValueError)
    })

    test('should reject an invalid default slippage', () => {
      expect(() => new NordsternProtocol(undefined, { chainId: CHAIN_ID, defaultSlippage: 5 })).toThrow(ValueError)
    })

    test.each([
      ['a convenience fee of 0 without a recipient', { convenienceFee: 0 }],
      ['a convenience fee of exactly 10%', { convenienceFee: 0.1, convenienceFeeRecipient: FEE_RECIPIENT }],
      ['a default slippage of 0', { defaultSlippage: 0 }]
    ])('should accept %s', (_, config) => {
      expect(() => new NordsternProtocol(undefined, { chainId: CHAIN_ID, ...config })).not.toThrow()
    })

    test.each([
      ['a negative convenience fee', { convenienceFee: -0.01, convenienceFeeRecipient: FEE_RECIPIENT }, 'convenienceFee must be a number between 0 and 0.1 (10%).'],
      ['a negative default slippage', { defaultSlippage: -0.01 }, 'defaultSlippage must be a decimal between 0 and 1 (e.g. 0.005 for 0.5%).'],
      ['a chain id of 0', { chainId: 0 }, "Invalid chainId: '0'."]
    ])('should reject %s', (_, config, message) => {
      const create = () => new NordsternProtocol(undefined, { chainId: CHAIN_ID, ...config })

      expect(create).toThrow(ValueError)
      expect(create).toThrow(message)
    })

    test('should reject an invalid chain id', () => {
      expect(() => new NordsternProtocol(undefined, { chainId: 'base' })).toThrow(ValueError)
    })
  })

  describe('quoteSwidge', () => {
    test('should successfully quote a swidge operation (exact-in)', async () => {
      const protocol = new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID })

      const quote = await protocol.quoteSwidge({ fromToken: 'native', toToken: USDC, fromTokenAmount: 10n ** 18n })

      expect(quote).toEqual({
        fromTokenAmount: 10n ** 18n,
        toTokenAmount: 3_000_000_000n,
        toTokenAmountMin: 2_985_000_000n,
        fees: [
          { type: 'network', amount: 200_000n * GAS_PRICE, token: NATIVE_TOKEN, chain: CHAIN_ID, included: false, description: expect.any(String) },
          { type: 'protocol', amount: 0n, token: USDC, chain: CHAIN_ID, included: true, description: 'Nordstern charges no protocol fee.' }
        ]
      })

      const [url] = aggregatorCalls()
      expect(url.pathname).toBe(`/aggregator/${CHAIN_ID}`)
      expect(Object.fromEntries(url.searchParams)).toEqual({
        src: NATIVE_TOKEN,
        dst: USDC,
        amount: '1000000000000000000',
        recipient: ADDRESS,
        slippage: '0.5'
      })
      expect(fetchMock.mock.calls[0][1].headers.Referer).toBe('https://wdk.tether.io')
      expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined()
    })

    test('should throw provider errors for a rejected API key and a rate limit', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID, apiKey: 'sk_live_test' })
      const quote = () => protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n })

      mockApi({ aggregator: () => jsonResponse(401) })
      await expect(quote()).rejects.toMatchObject({ name: 'ProviderError', reason: 'UNAUTHORIZED' })

      mockApi({ aggregator: () => ({ ...jsonResponse(429), headers: new Headers({ 'Retry-After': '3' }) }) })
      await expect(quote()).rejects.toMatchObject({ name: 'ProviderError', reason: 'INTERNAL_SERVER_ERROR', message: 'The Nordstern API rate limit was reached. Retry after 3 s. An API key gives your project its own limit.' })

      mockApi({ aggregator: () => jsonResponse(429) })
      await expect(quote()).rejects.toMatchObject({ name: 'ProviderError', reason: 'INTERNAL_SERVER_ERROR', message: 'The Nordstern API rate limit was reached. An API key gives your project its own limit.' })
    })

    test('should send the API key as a Bearer token', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID, apiKey: 'sk_live_test' })

      await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n })

      await protocol.getSupportedChains()

      expect(fetchMock.mock.calls.map(([, init]) => init.headers.Authorization)).toEqual(['Bearer sk_live_test', 'Bearer sk_live_test'])
    })

    test('should throw for exact-out quotes', async () => {
      const protocol = new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID })

      const promise = protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n, toTokenAmount: 1000n })

      await expect(promise).rejects.toThrow(ValueError)
      await expect(promise).rejects.toThrow('Nordstern only supports exact-in swaps')
      expect(fetchMock).not.toHaveBeenCalled()
    })

    test('should throw for cross-chain quotes', async () => {
      const protocol = new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID })

      await expect(protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, toChain: 1, fromTokenAmount: 1n }))
        .rejects.toThrow('same-chain')
    })

    test('should accept toChain equal to the source chain', async () => {
      const protocol = new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID })

      await expect(protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, toChain: String(CHAIN_ID), fromTokenAmount: 1n }))
        .resolves.toMatchObject({ toTokenAmount: 3_000_000_000n })
    })

    test('should throw on invalid token addresses', async () => {
      const protocol = new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID })

      await expect(protocol.quoteSwidge({ fromToken: 'USDT', toToken: USDC, fromTokenAmount: 1n }))
        .rejects.toThrow(InvalidTokenError)
    })

    test('should throw on a missing, zero or negative amount', async () => {
      const protocol = new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID })

      await expect(protocol.quoteSwidge({ fromToken: WETH, toToken: USDC })).rejects.toThrow(ValueError)
      await expect(protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 0 })).rejects.toThrow(ValueError)
      await expect(protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: -1n })).rejects.toThrow('fromTokenAmount must be greater than zero.')
    })

    test('should convert decimal slippage to percent and pass the recipient', async () => {
      const protocol = new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID })

      await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n, slippage: 0.01, recipient: RECIPIENT })

      const [url] = aggregatorCalls()
      expect(url.searchParams.get('slippage')).toBe('1')
      expect(url.searchParams.get('recipient')).toBe(RECIPIENT)
    })

    test('should use the configured default slippage', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID, defaultSlippage: 0.01 })

      await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n })

      expect(aggregatorCalls()[0].searchParams.get('slippage')).toBe('1')
    })

    test('should prefer the call slippage over the default and send a slippage of 0 as is', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID, defaultSlippage: 0.01 })

      await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n, slippage: 0.02 })
      await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n, slippage: 0 })

      expect(aggregatorCalls().map(url => url.searchParams.get('slippage'))).toEqual(['2', '0'])
    })

    test('should send requests to the configured base URL with the configured referrer', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID, baseUrl: 'https://dummy-api.url/', referrer: 'https://dummy-wallet.app' })

      await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n })

      const [url, init] = fetchMock.mock.calls[0]
      expect(url.startsWith(`https://dummy-api.url/aggregator/${CHAIN_ID}?`)).toBe(true)
      expect(init.headers.Referer).toBe('https://dummy-wallet.app')
    })

    test('should map the zero address to the native token', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      await protocol.quoteSwidge({ fromToken: '0x0000000000000000000000000000000000000000', toToken: USDC, fromTokenAmount: 1n })

      expect(aggregatorCalls()[0].searchParams.get('src')).toBe(NATIVE_TOKEN)
    })

    test('should throw on an invalid slippage', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      const error = await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n, slippage: 1 }).catch(e => e)

      expect(error).toBeInstanceOf(ValueError)
      expect(error.message).toBe('slippage must be a decimal between 0 and 1 (e.g. 0.005 for 0.5%).')
      expect(fetchMock).not.toHaveBeenCalled()
    })

    test('should throw on a minAmountOut that is not an integer amount', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      const error = await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n, minAmountOut: '1.5' }).catch(e => e)

      expect(error).toBeInstanceOf(ValueError)
      expect(error.message).toBe('minAmountOut must be an integer amount in base units.')
      expect(fetchMock).not.toHaveBeenCalled()
    })

    test('should quote without an account, using a placeholder recipient and no network fee', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      const quote = await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n })

      expect(aggregatorCalls()[0].searchParams.get('recipient')).toBe(QUOTE_RECIPIENT_PLACEHOLDER)
      expect(quote.fees.map(f => f.type)).toEqual(['protocol'])
    })

    test('should price gas with config.provider when there is no account', async () => {
      const request = jest.fn(async ({ method }) => method === 'eth_gasPrice' ? '0x2' : null)
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID, provider: { request } })

      const quote = await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n })

      expect(quote.fees[0]).toMatchObject({ type: 'network', amount: 400_000n })
    })

    test('should price gas with config.provider over the account provider', async () => {
      const request = jest.fn(async () => '0x2')
      const account = makeAccount()
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID, provider: { request } })

      const quote = await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n })

      expect(quote.fees[0]).toEqual(expect.objectContaining({ type: 'network', amount: 400_000n }))
      expect(request).toHaveBeenCalledWith({ method: 'eth_gasPrice', params: [] })
      expect(account._provider.send).not.toHaveBeenCalled()
    })

    test('should leave out the network fee when gas cannot be priced', async () => {
      const account = makeAccount({ _provider: { send: makeRpc({ eth_gasPrice: () => { throw new Error('rpc down') } }) } })
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID })

      const quote = await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n })

      expect(quote.fees.map(f => f.type)).toEqual(['protocol'])
    })

    test('should read the chain id from the provider when it is not configured', async () => {
      const protocol = new NordsternProtocol(makeAccount())

      await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n })

      expect(aggregatorCalls()[0].pathname).toBe(`/aggregator/${CHAIN_ID}`)
    })

    test('should throw without a chain id or provider', async () => {
      const protocol = new NordsternProtocol()

      await expect(protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n }))
        .rejects.toThrow(ValueError)
    })

    test('should split the convenience fee into protocol and affiliate fees', async () => {
      routes = [makeRoute({ toAmount: '2985000000', convenienceFee: 0.5, convenienceFeeAmount: '15000000' })]
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID, convenienceFee: 0.005, convenienceFeeRecipient: FEE_RECIPIENT })

      const quote = await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n })

      const params = aggregatorCalls()[0].searchParams
      expect(params.get('convenienceFee')).toBe('0.5')
      expect(params.get('convenienceFeeRecipient')).toBe(FEE_RECIPIENT)
      expect(quote.fees).toEqual([
        expect.objectContaining({ type: 'protocol', amount: 3_000_000n, token: USDC, included: true }),
        expect.objectContaining({ type: 'affiliate', amount: 12_000_000n, token: USDC, included: true })
      ])
    })

    test('should tighten the slippage to meet minAmountOut', async () => {
      routes = [makeRoute(), makeRoute({ minToAmount: '2995000000' })]
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      const quote = await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n, minAmountOut: 2_995_000_000n })

      const calls = aggregatorCalls()
      expect(calls).toHaveLength(2)
      expect(calls[1].searchParams.get('slippage')).toBe('0.1666')
      expect(quote.toTokenAmountMin).toBe(2_995_000_000n)
    })

    test('should accept a minAmountOut equal to the route output', async () => {
      routes = [makeRoute(), makeRoute({ minToAmount: '3000000000' })]
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      const quote = await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n, minAmountOut: 3_000_000_000n })

      expect(aggregatorCalls()[1].searchParams.get('slippage')).toBe('0')
      expect(quote.toTokenAmountMin).toBe(3_000_000_000n)
    })

    test('should throw if minAmountOut is above the best route', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      const promise = protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n, minAmountOut: 4_000_000_000n })

      await expect(promise).rejects.toThrow(SwidgeError)
      await expect(promise).rejects.toMatchObject({ reason: SwidgeErrorReason.COULD_NOT_MET_THRESHOLD })
    })

    test('should throw a no-route error on HTTP 422', async () => {
      mockApi({ aggregator: () => jsonResponse(422, { error: 'no swap route found' }) })
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      const promise = protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n })

      await expect(promise).rejects.toThrow(NordsternNoRouteError)
      await expect(promise).rejects.toMatchObject({ reason: 'NO_ROUTE', message: 'no swap route found' })
    })

    test('should throw a value error on HTTP 400 and on an unsupported chain (404)', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      mockApi({ aggregator: () => jsonResponse(400, { error: 'amount must be provided' }) })
      await expect(protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n })).rejects.toThrow(ValueError)

      mockApi({ aggregator: () => jsonResponse(404) })
      await expect(protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n })).rejects.toThrow('not supported')
    })

    test('should throw provider errors on server and network failures', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      mockApi({ aggregator: () => jsonResponse(502, { error: 'rpc failed' }) })
      await expect(protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n }))
        .rejects.toMatchObject({ name: 'ProviderError', reason: 'INTERNAL_SERVER_ERROR' })

      mockApi({ aggregator: () => { throw new TypeError('fetch failed') } })
      await expect(protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n }))
        .rejects.toMatchObject({ name: 'ProviderError', reason: 'NETWORK_ERROR' })

      mockApi({ aggregator: () => jsonResponse(403) })
      await expect(protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n }))
        .rejects.toMatchObject({ name: 'ProviderError', reason: 'FORBIDDEN' })
    })
  })

  describe('swidge', () => {
    test('should successfully perform a swidge operation (exact-in, native input)', async () => {
      const account = makeAccount()
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID })

      const result = await protocol.swidge({ fromToken: NATIVE_TOKEN, toToken: USDC, fromTokenAmount: 10n ** 18n })

      expect(account.approve).not.toHaveBeenCalled()
      expect(Object.fromEntries(aggregatorCalls()[0].searchParams)).toEqual({ src: NATIVE_TOKEN, dst: USDC, amount: '1000000000000000000', recipient: ADDRESS, slippage: '0.5' })
      expect(account.sendTransaction).toHaveBeenCalledWith({ to: GUARD, data: '0xdeadbeef', value: 10n ** 18n })
      expect(result).toEqual({
        id: `${CHAIN_ID}:${TX_HASH}`,
        hash: TX_HASH,
        fees: expect.arrayContaining([expect.objectContaining({ type: 'network', amount: 200_000n * GAS_PRICE })]),
        transactions: [{ hash: TX_HASH, chain: CHAIN_ID, type: 'source' }],
        fromTokenAmount: 10n ** 18n,
        toTokenAmount: 3_000_000_000n,
        toTokenAmountMin: 2_985_000_000n
      })
    })

    test('should approve the exact amount, wait, refresh the route and swap (ERC-20 input)', async () => {
      routes = [
        makeRoute({ src: WETH, tx: { to: GUARD, data: '0x01', value: '0' } }),
        makeRoute({ src: WETH, tx: { to: GUARD, data: '0x02', value: '0' } })
      ]
      const account = makeAccount()
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID })

      const result = await protocol.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n })

      expect(account.getAllowance).toHaveBeenCalledWith(WETH, GUARD)
      expect(account.approve).toHaveBeenCalledWith({ token: WETH, spender: GUARD, amount: 10n ** 18n })
      expect(account.waitForTransaction).toHaveBeenCalledWith(APPROVAL_HASH, { timeout: 120_000 })
      expect(aggregatorCalls()).toHaveLength(2)
      expect(account.sendTransaction).toHaveBeenCalledWith({ to: GUARD, data: '0x02', value: 0n })
      expect(result.transactions).toEqual([
        { hash: APPROVAL_HASH, chain: CHAIN_ID, type: 'approval' },
        { hash: TX_HASH, chain: CHAIN_ID, type: 'source' }
      ])
    })

    test('should skip the approval when the allowance is sufficient', async () => {
      routes = [makeRoute({ src: WETH, tx: { to: GUARD, data: '0x01', value: '0' } })]
      const account = makeAccount({ getAllowance: jest.fn(async () => 10n ** 30n) })
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID })

      await protocol.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n })

      expect(account.approve).not.toHaveBeenCalled()
      expect(aggregatorCalls()).toHaveLength(1)
    })

    test('should not approve and should throw before sending when skipApproval is set and the allowance is too low', async () => {
      routes = [makeRoute({ src: WETH, tx: { to: GUARD, data: '0x01', value: '0' } })]
      const account = makeAccount({ getAllowance: jest.fn(async () => 5n) })
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID, skipApproval: true })

      const error = await protocol.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n }).catch(e => e)

      expect(error).toBeInstanceOf(NordsternInsufficientAllowanceError)
      expect(error).toMatchObject({ reason: 'INSUFFICIENT_ALLOWANCE', spender: GUARD, allowance: 5n, required: 10n ** 18n })
      expect(account.approve).not.toHaveBeenCalled()
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('should swap without approving when skipApproval is set and the allowance is sufficient', async () => {
      routes = [makeRoute({ src: WETH, tx: { to: GUARD, data: '0x01', value: '0' } })]
      const account = makeAccount({ getAllowance: jest.fn(async () => 10n ** 18n) })
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID, skipApproval: true })

      const result = await protocol.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n })

      expect(account.approve).not.toHaveBeenCalled()
      expect(result.transactions).toEqual([{ hash: TX_HASH, chain: CHAIN_ID, type: 'source' }])
    })

    test('should reset a non-zero USDT allowance on Ethereum before approving', async () => {
      routes = [makeRoute({ src: USDT_ETHEREUM, fromAmount: '1000000', tx: { to: GUARD, data: '0x01', value: '0' } })]
      const account = makeAccount({ getAllowance: jest.fn(async () => 5n) })
      const protocol = new NordsternProtocol(account, { chainId: 1 })

      const result = await protocol.swidge({ fromToken: USDT_ETHEREUM, toToken: USDC, fromTokenAmount: 1_000_000n })

      expect(account.approve.mock.calls).toEqual([
        [{ token: USDT_ETHEREUM, spender: GUARD, amount: 0n }],
        [{ token: USDT_ETHEREUM, spender: GUARD, amount: 1_000_000n }]
      ])
      expect(account.waitForTransaction.mock.calls).toEqual([[RESET_HASH, { timeout: 120_000 }], [APPROVAL_HASH, { timeout: 120_000 }]])
      expect(result.transactions.map(t => t.hash)).toEqual([RESET_HASH, APPROVAL_HASH, TX_HASH])
    })

    test.each([
      ['another token on Ethereum', 1, WETH],
      ['USDT on another chain', CHAIN_ID, USDT_ETHEREUM]
    ])('should not reset a non-zero allowance for %s', async (_, chainId, token) => {
      routes = [makeRoute({ src: token, fromAmount: '1000000', tx: { to: GUARD, data: '0x01', value: '0' } })]
      const account = makeAccount({ getAllowance: jest.fn(async () => 5n) })
      const protocol = new NordsternProtocol(account, { chainId })

      await protocol.swidge({ fromToken: token, toToken: USDC, fromTokenAmount: 1_000_000n })

      expect(account.approve.mock.calls).toEqual([[{ token, spender: GUARD, amount: 1_000_000n }]])
    })

    test('should not reset a zero USDT allowance on Ethereum', async () => {
      routes = [makeRoute({ src: USDT_ETHEREUM, fromAmount: '1000000', tx: { to: GUARD, data: '0x01', value: '0' } })]
      const account = makeAccount()
      const protocol = new NordsternProtocol(account, { chainId: 1 })

      await protocol.swidge({ fromToken: USDT_ETHEREUM, toToken: USDC, fromTokenAmount: 1_000_000n })

      expect(account.approve.mock.calls).toEqual([[{ token: USDT_ETHEREUM, spender: GUARD, amount: 1_000_000n }]])
    })

    test('should not swap when the approval fails', async () => {
      routes = [makeRoute({ src: WETH, tx: { to: GUARD, data: '0x01', value: '0' } })]
      const account = makeAccount({ waitForTransaction: jest.fn(async (hash) => ({ hash, finality: 'confirmed', success: false })) })
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID })

      await expect(protocol.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n }))
        .rejects.toThrow(NordsternApprovalError)
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('should not swap when the approval is dropped', async () => {
      routes = [makeRoute({ src: WETH, tx: { to: GUARD, data: '0x01', value: '0' } })]
      const account = makeAccount({ waitForTransaction: jest.fn(async (hash) => ({ hash, finality: 'dropped' })) })
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID })

      await expect(protocol.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n }))
        .rejects.toMatchObject({ name: 'NordsternApprovalError', reason: 'APPROVAL_FAILED', message: `The approval transaction '${APPROVAL_HASH}' failed.` })
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('should throw an approval error if the wallet times out waiting for the approval', async () => {
      routes = [makeRoute({ src: WETH, tx: { to: GUARD, data: '0x01', value: '0' } })]
      const timeout = new TimeoutError('Transaction not confirmed in time.')
      const account = makeAccount({ waitForTransaction: jest.fn(async () => { throw timeout }) })
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID, approvalTimeout: 5_000 })

      const error = await protocol.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n }).catch(e => e)

      expect(error).toBeInstanceOf(NordsternApprovalError)
      expect(error.reason).toBe('APPROVAL_FAILED')
      expect(error.message).toBe(`The approval transaction '${APPROVAL_HASH}' was not mined within 5000 ms.`)
      expect(error.cause).toBe(timeout)
      expect(account.waitForTransaction).toHaveBeenCalledWith(APPROVAL_HASH, { timeout: 5_000 })
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('should pass other wallet errors through while waiting for the approval', async () => {
      routes = [makeRoute({ src: WETH, tx: { to: GUARD, data: '0x01', value: '0' } })]
      const failure = new ProviderError('rpc down', { reason: 'NETWORK_ERROR' })
      const account = makeAccount({ waitForTransaction: jest.fn(async () => { throw failure }) })
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID })

      await expect(protocol.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n })).rejects.toBe(failure)
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('should poll receipts when the account cannot wait for transactions', async () => {
      routes = [makeRoute({ src: WETH, tx: { to: GUARD, data: '0x01', value: '0' } })]
      const send = makeRpc({ eth_getTransactionReceipt: () => ({ status: '0x1' }) })
      const account = makeAccount({ _provider: { send }, waitForTransaction: undefined })
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID })

      await protocol.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n })

      expect(send).toHaveBeenCalledWith('eth_getTransactionReceipt', [APPROVAL_HASH])
      expect(account.sendTransaction).toHaveBeenCalledWith({ to: GUARD, data: '0x01', value: 0n })
    })

    test('should throw if the account is read-only', async () => {
      const protocol = new NordsternProtocol(makeReadOnlyAccount(), { chainId: CHAIN_ID })

      await expect(protocol.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n }))
        .rejects.toThrow(AccountRequiredError)
    })

    test('should throw if there is no account', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      await expect(protocol.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n }))
        .rejects.toThrow(AccountRequiredError)
    })

    test('should throw if the swidge fees exceed the max protocol fee configuration', async () => {
      routes = [makeRoute({ toAmount: '2985000000', convenienceFeeAmount: '15000000' })]
      const account = makeAccount()
      const protocol = new NordsternProtocol(account, {
        chainId: CHAIN_ID,
        convenienceFee: 0.005,
        convenienceFeeRecipient: FEE_RECIPIENT,
        maxProtocolFeeBps: 5 // Nordstern's share is 10 bps of the output
      })

      await expect(protocol.swidge({ fromToken: NATIVE_TOKEN, toToken: USDC, fromTokenAmount: 10n ** 18n }))
        .rejects.toThrow(MaximumFeeExceededError)
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('should apply per-call fee limits over the protocol configuration', async () => {
      routes = [makeRoute({ toAmount: '2985000000', convenienceFeeAmount: '15000000' })]
      const account = makeAccount()
      const protocol = new NordsternProtocol(account, {
        chainId: CHAIN_ID,
        convenienceFee: 0.005,
        convenienceFeeRecipient: FEE_RECIPIENT,
        maxProtocolFeeBps: 100
      })

      await expect(protocol.swidge({ fromToken: NATIVE_TOKEN, toToken: USDC, fromTokenAmount: 10n ** 18n }, { maxProtocolFeeBps: 5 }))
        .rejects.toThrow(MaximumFeeExceededError)

      await expect(protocol.swidge({ fromToken: NATIVE_TOKEN, toToken: USDC, fromTokenAmount: 10n ** 18n }, { maxProtocolFeeBps: 10 }))
        .resolves.toMatchObject({ hash: TX_HASH })
    })

    test('should throw if the swidge fees exceed the max network fee configuration (native input)', async () => {
      // 200k gas at 1 gwei = 0.0002 ETH = 2 bps of 1 ETH
      const account = makeAccount()

      await expect(new NordsternProtocol(account, { chainId: CHAIN_ID, maxNetworkFeeBps: 1 })
        .swidge({ fromToken: NATIVE_TOKEN, toToken: USDC, fromTokenAmount: 10n ** 18n }))
        .rejects.toThrow(MaximumFeeExceededError)

      await expect(new NordsternProtocol(account, { chainId: CHAIN_ID, maxNetworkFeeBps: 2 })
        .swidge({ fromToken: NATIVE_TOKEN, toToken: USDC, fromTokenAmount: 10n ** 18n }))
        .resolves.toMatchObject({ hash: TX_HASH })
    })

    test('should compare the network fee with the output when the output is native', async () => {
      routes = [makeRoute({ src: USDC, dst: NATIVE_TOKEN, fromAmount: '3000000000', toAmount: '1000000000000000000', minToAmount: '995000000000000000', tx: { to: GUARD, data: '0x01', value: '0' } })]
      const account = makeAccount({ getAllowance: jest.fn(async () => 10n ** 30n) })

      await expect(new NordsternProtocol(account, { chainId: CHAIN_ID, maxNetworkFeeBps: 1 })
        .swidge({ fromToken: USDC, toToken: NATIVE_TOKEN, fromTokenAmount: 3_000_000_000n }))
        .rejects.toThrow(MaximumFeeExceededError)
    })

    test('should convert the network fee with USD prices for token-to-token swaps', async () => {
      // 0.0002 ETH at $3000 = $0.60 on a $3000 USDC input = 2 bps. USDC has 6 decimals.
      routes = [makeRoute({ src: USDC, dst: DAI, fromAmount: '3000000000', toAmount: '3000000000000000000000', minToAmount: '2985000000000000000000', tx: { to: GUARD, data: '0x01', value: '0' } })]
      mockApi({ prices: () => jsonResponse(200, { [NATIVE_TOKEN.toLowerCase()]: 3000, [USDC.toLowerCase()]: 1 }) })
      const send = makeRpc({ eth_call: () => '0x' + (6).toString(16).padStart(64, '0') })
      const account = makeAccount({ _provider: { send }, getAllowance: jest.fn(async () => 10n ** 30n) })

      await expect(new NordsternProtocol(account, { chainId: CHAIN_ID, maxNetworkFeeBps: 1.5 })
        .swidge({ fromToken: USDC, toToken: DAI, fromTokenAmount: 3_000_000_000n }))
        .rejects.toThrow(MaximumFeeExceededError)

      await expect(new NordsternProtocol(account, { chainId: CHAIN_ID, maxNetworkFeeBps: 2.5 })
        .swidge({ fromToken: USDC, toToken: DAI, fromTokenAmount: 3_000_000_000n }))
        .resolves.toMatchObject({ hash: TX_HASH })

      const priceUrl = new URL(fetchMock.mock.calls.map(([url]) => url).find(url => url.includes('/prices/')))
      expect(priceUrl.pathname).toBe(`/prices/${CHAIN_ID}`)
      expect(priceUrl.searchParams.get('token')).toBe(`${NATIVE_TOKEN},${USDC}`)
    })

    test('should reject when the network fee cannot be converted', async () => {
      routes = [makeRoute({ src: USDC, dst: DAI, fromAmount: '3000000000', tx: { to: GUARD, data: '0x01', value: '0' } })]
      mockApi({ prices: () => jsonResponse(200, { [NATIVE_TOKEN]: 3000, [USDC]: null }) })
      const account = makeAccount({ getAllowance: jest.fn(async () => 10n ** 30n) })

      await expect(new NordsternProtocol(account, { chainId: CHAIN_ID, maxNetworkFeeBps: 100 })
        .swidge({ fromToken: USDC, toToken: DAI, fromTokenAmount: 3_000_000_000n }))
        .rejects.toThrow('cannot be checked')
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('should check fee limits again on the route refreshed after the approval', async () => {
      routes = [
        makeRoute({ src: WETH, tx: { to: GUARD, data: '0x01', value: '0' } }),
        makeRoute({ src: WETH, toAmount: '2985000000', convenienceFeeAmount: '15000000', tx: { to: GUARD, data: '0x02', value: '0' } })
      ]
      const account = makeAccount()
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID, convenienceFee: 0.005, convenienceFeeRecipient: FEE_RECIPIENT, maxProtocolFeeBps: 1 })

      await expect(protocol.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n }))
        .rejects.toThrow(MaximumFeeExceededError)
      expect(account.approve).toHaveBeenCalledTimes(1)
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('should reject when the native token has no USD price', async () => {
      routes = [makeRoute({ src: USDC, dst: DAI, fromAmount: '3000000000', tx: { to: GUARD, data: '0x01', value: '0' } })]
      mockApi({ prices: () => jsonResponse(200, { [USDC]: 1 }) })
      const account = makeAccount({ getAllowance: jest.fn(async () => 10n ** 30n) })

      await expect(new NordsternProtocol(account, { chainId: CHAIN_ID, maxNetworkFeeBps: 100 })
        .swidge({ fromToken: USDC, toToken: DAI, fromTokenAmount: 3_000_000_000n }))
        .rejects.toThrow(MaximumFeeExceededError)
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('should check fee limits before spending gas on an approval', async () => {
      routes = [makeRoute({ src: WETH, toAmount: '2985000000', convenienceFeeAmount: '15000000', tx: { to: GUARD, data: '0x01', value: '0' } })]
      const account = makeAccount()
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID, convenienceFee: 0.005, convenienceFeeRecipient: FEE_RECIPIENT, maxProtocolFeeBps: 1 })

      await expect(protocol.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n }))
        .rejects.toThrow(MaximumFeeExceededError)
      expect(account.approve).not.toHaveBeenCalled()
    })

    test('should check the network fee limit before spending gas on an approval', async () => {
      // 200k gas at 1 gwei = 0.0002 ETH = 2 bps of the 1 ETH output
      routes = [makeRoute({ src: USDC, dst: NATIVE_TOKEN, fromAmount: '3000000000', toAmount: '1000000000000000000', minToAmount: '995000000000000000', tx: { to: GUARD, data: '0x01', value: '0' } })]
      const account = makeAccount()
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID, maxNetworkFeeBps: 1 })

      await expect(protocol.swidge({ fromToken: USDC, toToken: NATIVE_TOKEN, fromTokenAmount: 3_000_000_000n }))
        .rejects.toThrow(MaximumFeeExceededError)
      expect(account.approve).not.toHaveBeenCalled()
    })

    test.each([
      ['a string', String(CHAIN_ID)],
      ['a bigint', BigInt(CHAIN_ID)]
    ])('should accept the chain id as %s', async (_, chainId) => {
      const protocol = new NordsternProtocol(makeAccount(), { chainId })

      const result = await protocol.swidge({ fromToken: NATIVE_TOKEN, toToken: USDC, fromTokenAmount: 10n ** 18n })

      expect(result.transactions).toEqual([{ hash: TX_HASH, chain: CHAIN_ID, type: 'source' }])
    })
  })

  describe('swidge errors after an approval was sent', () => {
    const swidgeWeth = { fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n }
    const approval = { hash: APPROVAL_HASH, chain: CHAIN_ID, type: 'approval' }

    beforeEach(() => {
      routes = [makeRoute({ src: WETH, tx: { to: GUARD, data: '0x01', value: '0' } })]
    })

    test('should carry the approval when it is dropped', async () => {
      const account = makeAccount({ waitForTransaction: jest.fn(async (hash) => ({ hash, finality: 'dropped' })) })

      const error = await new NordsternProtocol(account, { chainId: CHAIN_ID }).swidge(swidgeWeth).catch(e => e)

      expect(error).toBeInstanceOf(NordsternApprovalError)
      expect(error.transactions).toEqual([approval])
    })

    test('should carry the approval when the route refresh fails', async () => {
      let calls = 0
      mockApi({ aggregator: () => ++calls === 1 ? jsonResponse(200, routes[0]) : jsonResponse(500, { error: 'upstream failed' }) })

      const error = await new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID }).swidge(swidgeWeth).catch(e => e)

      expect(error).toBeInstanceOf(ProviderError)
      expect(error.message).toBe('upstream failed')
      expect(error.transactions).toEqual([approval])
    })

    test('should carry the approval when the refreshed route exceeds a fee limit', async () => {
      routes.push(makeRoute({ src: WETH, toAmount: '2985000000', convenienceFeeAmount: '15000000', tx: { to: GUARD, data: '0x02', value: '0' } }))
      const protocol = new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID, convenienceFee: 0.005, convenienceFeeRecipient: FEE_RECIPIENT, maxProtocolFeeBps: 1 })

      const error = await protocol.swidge(swidgeWeth).catch(e => e)

      expect(error).toBeInstanceOf(MaximumFeeExceededError)
      expect(error.transactions).toEqual([approval])
    })

    test('should carry the approval when sending the swap fails', async () => {
      const rejected = new Error('user rejected the request')
      const account = makeAccount({ sendTransaction: jest.fn(async () => { throw rejected }) })

      await expect(new NordsternProtocol(account, { chainId: CHAIN_ID }).swidge(swidgeWeth)).rejects.toBe(rejected)
      expect(rejected.transactions).toEqual([approval])
    })

    test('should carry the USDT reset and the approval on Ethereum', async () => {
      routes = [makeRoute({ src: USDT_ETHEREUM, fromAmount: '1000000', tx: { to: GUARD, data: '0x01', value: '0' } })]
      const send = makeRpc({ eth_chainId: () => '0x1' })
      const rejected = new Error('user rejected the request')
      const account = makeAccount({ _provider: { send }, getAllowance: jest.fn(async () => 1n), sendTransaction: jest.fn(async () => { throw rejected }) })

      await expect(new NordsternProtocol(account, { chainId: 1 }).swidge({ fromToken: USDT_ETHEREUM, toToken: USDC, fromTokenAmount: 1_000_000n })).rejects.toBe(rejected)
      expect(rejected.transactions).toEqual([
        { hash: RESET_HASH, chain: 1, type: 'approval' },
        { hash: APPROVAL_HASH, chain: 1, type: 'approval' }
      ])
    })

    test('should not add transactions to an error thrown before anything was sent', async () => {
      routes = [makeRoute()]
      const rejected = new Error('user rejected the request')
      const account = makeAccount({ sendTransaction: jest.fn(async () => { throw rejected }) })

      await expect(new NordsternProtocol(account, { chainId: CHAIN_ID }).swidge({ fromToken: NATIVE_TOKEN, toToken: USDC, fromTokenAmount: 10n ** 18n })).rejects.toBe(rejected)
      expect(rejected).not.toHaveProperty('transactions')
    })
  })

  describe('getSwidgeStatus', () => {
    test('should successfully return the status of an operation', async () => {
      const account = makeAccount()
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID })

      await expect(protocol.getSwidgeStatus(`${CHAIN_ID}:${TX_HASH}`)).resolves.toEqual({
        status: 'completed',
        transactions: [{ hash: TX_HASH, chain: CHAIN_ID, type: 'source' }]
      })

      account.getTransaction.mockResolvedValueOnce({ hash: TX_HASH, finality: 'pending', confirmations: 0 })
      await expect(protocol.getSwidgeStatus(`${CHAIN_ID}:${TX_HASH}`)).resolves.toMatchObject({ status: 'pending' })

      account.getTransaction.mockResolvedValueOnce({ hash: TX_HASH, finality: 'final', success: false })
      await expect(protocol.getSwidgeStatus(`${CHAIN_ID}:${TX_HASH}`)).resolves.toMatchObject({ status: 'failed' })

      account.getTransaction.mockResolvedValueOnce({ hash: TX_HASH, finality: 'dropped' })
      await expect(protocol.getSwidgeStatus(`${CHAIN_ID}:${TX_HASH}`)).resolves.toMatchObject({ status: 'failed' })
    })

    test('should successfully return the status of an operation by filtering the source and target chain', async () => {
      const protocol = new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID })

      await expect(protocol.getSwidgeStatus(TX_HASH, { fromChain: CHAIN_ID, toChain: CHAIN_ID }))
        .resolves.toMatchObject({ status: 'completed' })

      await expect(protocol.getSwidgeStatus(TX_HASH, { fromChain: 1 })).rejects.toThrow(ValueError)
    })

    test('should throw if no operation exists for the given id', async () => {
      const account = makeAccount({ getTransaction: jest.fn(async () => { throw new NoSuchElementError('not found') }) })
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID })

      await expect(protocol.getSwidgeStatus(`${CHAIN_ID}:${TX_HASH}`)).rejects.toThrow(NoSuchElementError)
    })

    test('should throw on invalid ids and ids from another chain', async () => {
      const protocol = new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID })

      await expect(protocol.getSwidgeStatus('')).rejects.toThrow(ValueError)
      await expect(protocol.getSwidgeStatus(`${CHAIN_ID}:0x1234`)).rejects.toThrow(ValueError)
      await expect(protocol.getSwidgeStatus(`1:${TX_HASH}`)).rejects.toThrow(ValueError)
    })

    test('should read the status over JSON-RPC without an account', async () => {
      const state = { receipt: null, tx: { hash: TX_HASH } }
      const request = jest.fn(async ({ method }) => method === 'eth_getTransactionReceipt' ? state.receipt : state.tx)
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID, provider: { request } })

      await expect(protocol.getSwidgeStatus(`${CHAIN_ID}:${TX_HASH}`)).resolves.toMatchObject({ status: 'pending' })

      state.receipt = { status: '0x1' }
      await expect(protocol.getSwidgeStatus(`${CHAIN_ID}:${TX_HASH}`)).resolves.toMatchObject({ status: 'completed' })

      state.receipt = { status: '0x0' }
      await expect(protocol.getSwidgeStatus(`${CHAIN_ID}:${TX_HASH}`)).resolves.toMatchObject({ status: 'failed' })

      state.receipt = null
      state.tx = null
      await expect(protocol.getSwidgeStatus(`${CHAIN_ID}:${TX_HASH}`)).rejects.toThrow(NoSuchElementError)
    })

    test('should use a JSON-RPC URL provider', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID, provider: 'https://rpc.example' })
      mockApi({ rpc: undefined })
      fetchMock.mockImplementation(async (url, init) => {
        expect(url).toBe('https://rpc.example')
        const { method } = JSON.parse(init.body)
        return jsonResponse(200, { jsonrpc: '2.0', id: 1, result: method === 'eth_getTransactionReceipt' ? { status: '0x1' } : null })
      })

      await expect(protocol.getSwidgeStatus(TX_HASH)).resolves.toMatchObject({ status: 'completed' })
    })
  })

  describe('getSupportedChains', () => {
    test('should successfully return supported chains', async () => {
      mockApi({
        chains: () => jsonResponse(200, {
          8453: { ChainID: 8453, ChainName: 'base', RouterAddress: GUARD },
          56: { ChainID: '56', ChainName: 'bsc', RouterAddress: GUARD },
          999999: { ChainID: 999999, ChainName: 'newchain', RouterAddress: GUARD }
        })
      })
      const protocol = new NordsternProtocol()

      const chains = await protocol.getSupportedChains()

      expect(chains).toEqual([
        { id: 8453, name: 'Base', type: 'evm', nativeToken: 'ETH' },
        { id: 56, name: 'BSC', type: 'evm', nativeToken: 'BNB' },
        { id: 999999, name: 'Newchain', type: 'evm', nativeToken: 'NATIVE' }
      ])

      await protocol.getSupportedChains()
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })
  })

  describe('getSupportedChains errors', () => {
    test('should throw a provider error when the API fails', async () => {
      mockApi({ chains: () => jsonResponse(502, { error: 'upstream failed' }) })

      await expect(new NordsternProtocol().getSupportedChains())
        .rejects.toMatchObject({ name: 'ProviderError', reason: 'INTERNAL_SERVER_ERROR', message: 'upstream failed' })
    })
  })

  describe('getSupportedTokens', () => {
    test('should throw not implemented, as Nordstern has no token list', async () => {
      await expect(new NordsternProtocol().getSupportedTokens()).rejects.toThrow(NotImplementedError)
    })
  })

  describe('legacy delegation', () => {
    test('quoteSwap should delegate to quoteSwidge', async () => {
      const protocol = new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID })

      const quote = await protocol.quoteSwap({ tokenIn: NATIVE_TOKEN, tokenOut: USDC, tokenInAmount: 10n ** 18n })

      expect(quote).toEqual({ fee: 200_000n * GAS_PRICE, tokenInAmount: 10n ** 18n, tokenOutAmount: 3_000_000_000n })
    })

    test('swap should delegate to swidge and return the swidge id as hash', async () => {
      const protocol = new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID })

      const result = await protocol.swap({ tokenIn: NATIVE_TOKEN, tokenOut: USDC, tokenInAmount: 10n ** 18n, to: RECIPIENT })

      expect(result).toEqual({ hash: `${CHAIN_ID}:${TX_HASH}`, fee: 200_000n * GAS_PRICE, tokenInAmount: 10n ** 18n, tokenOutAmount: 3_000_000_000n })
      expect(aggregatorCalls()[0].searchParams.get('recipient')).toBe(RECIPIENT)
    })

    test('swap should wrap swidge errors in swap errors', async () => {
      mockApi({ aggregator: () => jsonResponse(422, { error: 'no swap route found' }) })
      const protocol = new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID })

      await expect(protocol.swap({ tokenIn: NATIVE_TOKEN, tokenOut: USDC, tokenInAmount: 1n }))
        .rejects.toThrow(SwapError)
    })

    test('swap should reject exact-out (tokenOutAmount)', async () => {
      const protocol = new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID })

      const promise = protocol.swap({ tokenIn: NATIVE_TOKEN, tokenOut: USDC, tokenInAmount: 1n, tokenOutAmount: 1n })

      await expect(promise).rejects.toThrow(ValueError)
      await expect(promise).rejects.toThrow('Nordstern only supports exact-in swaps')
    })

    test('bridge and quoteBridge should be rejected as cross-chain operations', async () => {
      const protocol = new NordsternProtocol(makeAccount(), { chainId: CHAIN_ID })

      await expect(protocol.quoteBridge({ token: USDC, targetChain: 1, recipient: RECIPIENT, amount: 1n }))
        .rejects.toThrow('same-chain')
      await expect(protocol.bridge({ token: USDC, targetChain: 1, recipient: RECIPIENT, amount: 1n }))
        .rejects.toThrow('same-chain')
    })
  })

  describe('error paths and fallbacks', () => {
    const erc20Route = (overrides = {}) => makeRoute({ src: WETH, tx: { to: GUARD, data: '0x01', value: '0' }, ...overrides })

    test('should reject missing options, a non-string token and invalid amounts or recipients', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      await expect(protocol.quoteSwidge(null)).rejects.toThrow(ValueError)
      await expect(protocol.quoteSwidge({ fromToken: 1, toToken: USDC, fromTokenAmount: 1n })).rejects.toThrow(InvalidTokenError)
      await expect(protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: '1.5' })).rejects.toThrow('integer amount')
      await expect(protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n, recipient: '0x1234' })).rejects.toThrow('Invalid recipient')
    })

    test('should reject negative fee limits in the configuration', () => {
      expect(() => new NordsternProtocol(undefined, { chainId: CHAIN_ID, maxNetworkFeeBps: -1 })).toThrow(ValueError)
      expect(() => new NordsternProtocol(undefined, { chainId: CHAIN_ID, maxProtocolFeeBps: 'abc' })).toThrow(ValueError)
    })

    test('should keep the first route when it already meets minAmountOut', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      const quote = await protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n, minAmountOut: 2_985_000_000n })

      expect(quote.toTokenAmountMin).toBe(2_985_000_000n)
      expect(aggregatorCalls()).toHaveLength(1)
    })

    test('should throw if the tightened route still misses minAmountOut', async () => {
      routes = [makeRoute({ minToAmount: '2900000000' }), makeRoute({ minToAmount: '2950000000' })]
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      await expect(protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n, minAmountOut: 2_990_000_000n }))
        .rejects.toMatchObject({ reason: SwidgeErrorReason.COULD_NOT_MET_THRESHOLD })
      expect(aggregatorCalls()).toHaveLength(2)
    })

    test('should use toAmount as the minimum when the route has no minToAmount', async () => {
      routes = [makeRoute({ minToAmount: undefined })]
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      await expect(protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n }))
        .resolves.toMatchObject({ toTokenAmountMin: 3_000_000_000n })
    })

    test('should throw if the account cannot approve an ERC-20 input', async () => {
      routes = [erc20Route()]
      const account = makeAccount({ approve: undefined })

      await expect(new NordsternProtocol(account, { chainId: CHAIN_ID }).swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n }))
        .rejects.toThrow('cannot approve')
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('should send a zero value when the route transaction has none', async () => {
      routes = [makeRoute({ src: WETH, tx: { to: GUARD, data: '0x01' } })]
      const account = makeAccount({ getAllowance: jest.fn(async () => 10n ** 30n) })

      await new NordsternProtocol(account, { chainId: CHAIN_ID }).swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n })

      expect(account.sendTransaction).toHaveBeenCalledWith({ to: GUARD, data: '0x01', value: 0n })
    })

    test('should read the allowance with eth_call when the account has no getAllowance', async () => {
      routes = [erc20Route()]
      const send = makeRpc({ eth_call: () => '0x' + (10n ** 30n).toString(16) })
      const account = makeAccount({ _provider: { send }, getAllowance: undefined })

      await new NordsternProtocol(account, { chainId: CHAIN_ID }).swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n })

      const data = '0xdd62ed3e' + ADDRESS.slice(2).padStart(64, '0') + GUARD.slice(2).toLowerCase().padStart(64, '0')
      expect(send).toHaveBeenCalledWith('eth_call', [{ to: WETH, data }, 'latest'])
      expect(account.approve).not.toHaveBeenCalled()
    })

    test('should throw if a polled approval receipt shows a revert', async () => {
      routes = [erc20Route()]
      const send = makeRpc({ eth_getTransactionReceipt: () => ({ status: '0x0' }) })
      const account = makeAccount({ _provider: { send }, waitForTransaction: undefined })

      await expect(new NordsternProtocol(account, { chainId: CHAIN_ID }).swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n }))
        .rejects.toMatchObject({ name: 'NordsternApprovalError', reason: 'APPROVAL_FAILED', message: `The approval transaction '${APPROVAL_HASH}' reverted.` })
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('should throw if a polled approval is not mined within approvalTimeout', async () => {
      jest.useFakeTimers()

      try {
        routes = [erc20Route()]
        const send = makeRpc({ eth_getTransactionReceipt: () => null })
        const account = makeAccount({ _provider: { send }, waitForTransaction: undefined })
        const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID, approvalTimeout: 3_000 })

        const assertion = expect(protocol.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 18n }))
          .rejects.toMatchObject({ name: 'NordsternApprovalError', reason: 'APPROVAL_FAILED', message: `The approval transaction '${APPROVAL_HASH}' was not mined within 3000 ms.` })
        await jest.advanceTimersByTimeAsync(4_000)
        await assertion

        expect(send.mock.calls.filter(([method]) => method === 'eth_getTransactionReceipt')).toHaveLength(3)
        expect(account.sendTransaction).not.toHaveBeenCalled()
      } finally {
        jest.useRealTimers()
      }
    })

    test('should reject when maxNetworkFeeBps is set but no provider can price gas', async () => {
      const account = makeAccount({ _provider: undefined })

      await expect(new NordsternProtocol(account, { chainId: CHAIN_ID, maxNetworkFeeBps: 100 })
        .swidge({ fromToken: NATIVE_TOKEN, toToken: USDC, fromTokenAmount: 10n ** 18n }))
        .rejects.toThrow('could not be estimated')
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('should swap a native output within maxNetworkFeeBps and reject a zero output', async () => {
      const nativeOut = { src: USDC, dst: NATIVE_TOKEN, fromAmount: '3000000000', minToAmount: '0', tx: { to: GUARD, data: '0x01', value: '0' } }
      const account = makeAccount({ getAllowance: jest.fn(async () => 10n ** 30n) })
      const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID, maxNetworkFeeBps: 100 })

      routes = [makeRoute({ ...nativeOut, toAmount: '1000000000000000000' })]
      await expect(protocol.swidge({ fromToken: USDC, toToken: NATIVE_TOKEN, fromTokenAmount: 3_000_000_000n })).resolves.toMatchObject({ hash: TX_HASH })

      routes = [makeRoute({ ...nativeOut, toAmount: '0' })]
      await expect(protocol.swidge({ fromToken: USDC, toToken: NATIVE_TOKEN, fromTokenAmount: 3_000_000_000n }))
        .rejects.toThrow(MaximumFeeExceededError)
    })

    test('should reject when the input token has no USD price', async () => {
      routes = [makeRoute({ src: USDC, dst: DAI, fromAmount: '3000000000', tx: { to: GUARD, data: '0x01', value: '0' } })]
      mockApi({ prices: () => jsonResponse(200, { [NATIVE_TOKEN]: 3000 }) })
      const account = makeAccount({ getAllowance: jest.fn(async () => 10n ** 30n) })

      await expect(new NordsternProtocol(account, { chainId: CHAIN_ID, maxNetworkFeeBps: 100 })
        .swidge({ fromToken: USDC, toToken: DAI, fromTokenAmount: 3_000_000_000n }))
        .rejects.toThrow('cannot be checked')
    })

    test('should throw ProviderRequiredError when a status needs RPC and there is no provider', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })

      await expect(protocol.getSwidgeStatus(`${CHAIN_ID}:${TX_HASH}`)).rejects.toThrow(ProviderRequiredError)
    })

    test('should reject a provider that is neither a URL, EIP-1193 nor send-based', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID, provider: {} })

      await expect(protocol.getSwidgeStatus(`${CHAIN_ID}:${TX_HASH}`)).rejects.toThrow('config.provider must be')
    })

    test('should throw provider errors when a JSON-RPC URL fails or returns an error', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID, provider: 'https://rpc.example' })
      const status = () => protocol.getSwidgeStatus(`${CHAIN_ID}:${TX_HASH}`)

      fetchMock.mockImplementation(async () => { throw new TypeError('fetch failed') })
      await expect(status()).rejects.toMatchObject({ name: 'ProviderError', reason: 'NETWORK_ERROR', message: expect.stringContaining('fetch failed') })

      fetchMock.mockImplementation(async () => { throw 'offline' }) // eslint-disable-line no-throw-literal
      await expect(status()).rejects.toThrow('offline')

      fetchMock.mockImplementation(async () => jsonResponse(200, { jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'header not found' } }))
      await expect(status()).rejects.toMatchObject({ name: 'ProviderError', reason: 'INTERNAL_SERVER_ERROR', message: expect.stringContaining('header not found') })

      fetchMock.mockImplementation(async () => jsonResponse(200, { jsonrpc: '2.0', id: 1, error: {} }))
      await expect(status()).rejects.toThrow('unknown error')
    })

    test('should map API timeouts, JSON 403s and empty success bodies', async () => {
      const protocol = new NordsternProtocol(undefined, { chainId: CHAIN_ID })
      const quote = () => protocol.quoteSwidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 1n })

      for (const status of [408, 504]) {
        mockApi({ aggregator: () => jsonResponse(status) })
        await expect(quote()).rejects.toMatchObject({ name: 'ProviderError', reason: 'REQUEST_TIMEOUT' })
      }

      mockApi({ aggregator: () => jsonResponse(403, { error: 'convenienceFee not allowed' }) })
      await expect(quote()).rejects.toThrow(ValueError)

      mockApi({ aggregator: () => jsonResponse(200) })
      await expect(quote()).rejects.toThrow('invalid response')

      mockApi({ aggregator: () => { throw 'offline' } }) // eslint-disable-line no-throw-literal
      await expect(quote()).rejects.toThrow('offline')
    })

    test('should abort API requests after the configured timeout', async () => {
      fetchMock.mockImplementation((url, { signal }) => new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
      }))

      await expect(new NordsternProtocol(undefined, { timeout: 10 }).getSupportedChains())
        .rejects.toMatchObject({ name: 'ProviderError', reason: 'REQUEST_TIMEOUT', message: 'The Nordstern API did not respond within 10 ms.' })
    })

    test('should time out API requests after 20 s by default', async () => {
      jest.useFakeTimers()

      try {
        fetchMock.mockImplementation((url, { signal }) => new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
        }))
        let settled = false
        const promise = new NordsternProtocol().getSupportedChains().finally(() => { settled = true })
        const assertion = expect(promise).rejects.toMatchObject({ name: 'ProviderError', reason: 'REQUEST_TIMEOUT' })

        await jest.advanceTimersByTimeAsync(19_999)
        expect(settled).toBe(false)

        await jest.advanceTimersByTimeAsync(1)
        await assertion
      } finally {
        jest.useRealTimers()
      }
    })

    test('should default to the public API and WDK referrer', async () => {
      await new NordsternProtocol().getSupportedChains()

      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe('https://api.nordstern.finance/chains')
      expect(init.headers.Referer).toBe('https://wdk.tether.io')
    })

    test('should build an insufficient allowance error without options', () => {
      const error = new NordsternInsufficientAllowanceError('too low')

      expect(error).toMatchObject({ reason: 'INSUFFICIENT_ALLOWANCE', spender: undefined, allowance: undefined, required: undefined })
    })

    test('should name a chain by its id when the API gives no name', async () => {
      mockApi({ chains: () => jsonResponse(200, { 777777: { ChainID: 777777, RouterAddress: GUARD } }) })

      await expect(new NordsternProtocol().getSupportedChains())
        .resolves.toEqual([{ id: 777777, name: '777777', type: 'evm', nativeToken: 'NATIVE' }])
    })
  })
})
