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

import WDK from '@tetherto/wdk'
import WalletManagerEvm from '@tetherto/wdk-wallet-evm'

import NordsternProtocol, { NATIVE_TOKEN } from '../index.js'

// Loads the module the way a WDK app does: through @tetherto/wdk core (registerWallet,
// registerProtocol, getAccount, getSwidgeProtocol), with a fake EIP-1193 provider and a mocked
// Nordstern API.

const SEED = 'test test test test test test test test test test test junk'
const CHAIN_ID = 8453
const GUARD = '0xC87De04e2EC1F4282dFF2933A2D58199f688fC3d'
const WETH = '0x4200000000000000000000000000000000000006'
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const SWAP_HASH = '0x' + '12'.repeat(32)
const APPROVAL_HASH = '0x' + '34'.repeat(32)

function makeRoute (src) {
  return {
    src,
    dst: USDC,
    fromAmount: '1000000000000000',
    toAmount: '3000000',
    minToAmount: '2985000',
    gasEstimate: '200000',
    tx: { to: GUARD, data: '0x3f0bde25', value: src === NATIVE_TOKEN ? '1000000000000000' : '0' }
  }
}

function makeProvider () {
  const sent = []
  const zero32 = '0x' + '00'.repeat(32)
  const block = { number: '0x10', hash: zero32, parentHash: zero32, timestamp: '0x1', nonce: '0x0000000000000000', difficulty: '0x0', gasLimit: '0x1c9c380', gasUsed: '0x0', miner: '0x' + '00'.repeat(20), extraData: '0x', baseFeePerGas: '0x3b9aca00', transactions: [] }
  const receipt = (hash) => ({ transactionHash: hash, blockHash: zero32, blockNumber: '0x10', status: '0x1', logs: [], gasUsed: '0x1', cumulativeGasUsed: '0x1', effectiveGasPrice: '0x1', from: '0x' + '00'.repeat(20), to: GUARD, transactionIndex: '0x0', type: '0x2', logsBloom: '0x' + '00'.repeat(256), contractAddress: null })

  const request = jest.fn(async ({ method, params }) => {
    switch (method) {
      case 'eth_chainId': return '0x' + CHAIN_ID.toString(16)
      case 'net_version': return String(CHAIN_ID)
      case 'eth_gasPrice': return '0x3b9aca00'
      case 'eth_maxPriorityFeePerGas': return '0x0'
      case 'eth_blockNumber': return '0x10'
      case 'eth_getBlockByNumber': return block
      case 'eth_estimateGas': return '0x30d40'
      case 'eth_getTransactionCount': return '0x' + sent.length.toString(16)
      case 'eth_call': return zero32 // allowance 0
      case 'eth_sendRawTransaction':
        sent.push(params[0])
        return request.hashes.shift()
      case 'eth_getTransactionByHash': return null
      case 'eth_getTransactionReceipt': return receipt(params[0])
      default: throw new Error(`unexpected rpc ${method}`)
    }
  })

  request.hashes = []

  return { request, sent }
}

let routes

beforeEach(() => {
  jest.spyOn(globalThis, 'fetch').mockImplementation(async () => ({
    ok: true,
    status: 200,
    json: async () => routes.length > 1 ? routes.shift() : routes[0]
  }))
})

afterEach(() => {
  jest.restoreAllMocks()
})

function makeWdk (provider, config = {}) {
  return new WDK(SEED)
    .registerWallet('base', WalletManagerEvm, { provider: { request: provider.request } })
    .registerProtocol('base', 'nordstern', NordsternProtocol, { chainId: CHAIN_ID, ...config })
}

describe('inside @tetherto/wdk core', () => {
  test('registerProtocol files the module as a swidge protocol', async () => {
    const provider = makeProvider()
    const wdk = makeWdk(provider)

    const account = await wdk.getAccount('base', 0)
    const nordstern = account.getSwidgeProtocol('nordstern')

    expect(nordstern).toBeInstanceOf(NordsternProtocol)
    expect(() => account.getSwapProtocol('nordstern')).toThrow('No swap protocol registered')
    wdk.dispose()
  })

  test('quotes through the WDK account, with the network fee priced on its provider', async () => {
    routes = [makeRoute(NATIVE_TOKEN)]
    const provider = makeProvider()
    const wdk = makeWdk(provider)

    const account = await wdk.getAccount('base', 0)
    const quote = await account.getSwidgeProtocol('nordstern').quoteSwidge({ fromToken: 'native', toToken: USDC, fromTokenAmount: 10n ** 15n })

    const url = new URL(globalThis.fetch.mock.calls[0][0])
    expect(url.searchParams.get('recipient')).toBe(await account.getAddress())
    expect(quote.toTokenAmount).toBe(3_000_000n)
    expect(quote.fees[0]).toMatchObject({ type: 'network', amount: 200_000n * 1_000_000_000n })
    wdk.dispose()
  })

  test('swaps an ERC-20 through the WDK account: approval, swap and status', async () => {
    routes = [makeRoute(WETH)]
    const provider = makeProvider()
    provider.request.hashes = [APPROVAL_HASH, SWAP_HASH]
    const wdk = makeWdk(provider, { approvalTimeout: 5_000 })

    const account = await wdk.getAccount('base', 0)
    const nordstern = account.getSwidgeProtocol('nordstern')
    const result = await nordstern.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 15n })

    expect(provider.sent).toHaveLength(2)
    expect(result.id).toBe(`${CHAIN_ID}:${SWAP_HASH}`)
    expect(result.transactions).toEqual([
      { hash: APPROVAL_HASH, chain: CHAIN_ID, type: 'approval' },
      { hash: SWAP_HASH, chain: CHAIN_ID, type: 'source' }
    ])
    await expect(nordstern.getSwidgeStatus(result.id)).resolves.toMatchObject({ status: 'completed' })
    wdk.dispose()
  })

  test('the legacy swap() call works through WDK core', async () => {
    routes = [makeRoute(NATIVE_TOKEN)]
    const provider = makeProvider()
    provider.request.hashes = [SWAP_HASH]
    const wdk = makeWdk(provider)

    const account = await wdk.getAccount('base', 0)
    const result = await account.getSwidgeProtocol('nordstern').swap({ tokenIn: NATIVE_TOKEN, tokenOut: USDC, tokenInAmount: 10n ** 15n })

    expect(result).toMatchObject({ hash: `${CHAIN_ID}:${SWAP_HASH}`, tokenInAmount: 10n ** 15n, tokenOutAmount: 3_000_000n })
    wdk.dispose()
  })

  test('a middleware that wraps the account does not break the protocol', async () => {
    routes = [makeRoute(NATIVE_TOKEN)]
    const provider = makeProvider()
    provider.request.hashes = [SWAP_HASH]
    const wdk = makeWdk(provider)

    wdk.registerMiddleware('base', async (account) => new Proxy(account, {}))

    const account = await wdk.getAccount('base', 0)
    const quote = await account.getSwidgeProtocol('nordstern').quoteSwidge({ fromToken: 'native', toToken: USDC, fromTokenAmount: 10n ** 15n })

    expect(quote.fees.map(f => f.type)).toEqual(['network', 'protocol'])
    wdk.dispose()
  })
})
