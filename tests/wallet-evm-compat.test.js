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

import { AccountRequiredError } from '@tetherto/wdk-wallet/protocols'
import { WalletAccountEvm, WalletAccountReadOnlyEvm } from '@tetherto/wdk-wallet-evm'

import NordsternProtocol, { NATIVE_TOKEN } from '../index.js'

// Exercises the module with real @tetherto/wdk-wallet-evm accounts over a fake EIP-1193 provider.

const SEED = 'test test test test test test test test test test test junk'
const CHAIN_ID = 8453
const GUARD = '0xC87De04e2EC1F4282dFF2933A2D58199f688fC3d'
const WETH = '0x4200000000000000000000000000000000000006'
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const TX_HASH = '0x' + '12'.repeat(32)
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
  const block = { number: '0x10', hash: '0x' + '00'.repeat(32), parentHash: '0x' + '00'.repeat(32), timestamp: '0x1', nonce: '0x0000000000000000', difficulty: '0x0', gasLimit: '0x1c9c380', gasUsed: '0x0', miner: '0x' + '00'.repeat(20), extraData: '0x', baseFeePerGas: '0x3b9aca00', transactions: [] }
  const request = jest.fn(async ({ method, params }) => {
    switch (method) {
      case 'eth_chainId': return '0x' + CHAIN_ID.toString(16)
      case 'net_version': return String(CHAIN_ID)
      case 'eth_gasPrice': return '0x3b9aca00'
      case 'eth_maxPriorityFeePerGas': return '0x0'
      case 'eth_blockNumber': return '0x10'
      case 'eth_getBlockByNumber': return block
      case 'eth_estimateGas': return '0x30d40'
      case 'eth_getTransactionCount': return '0x0'
      case 'eth_call': return '0x' + '00'.repeat(32) // allowance 0
      case 'eth_sendRawTransaction': {
        sent.push(params[0])
        return sent.length === 1 && request.approvalFirst ? APPROVAL_HASH : TX_HASH
      }
      case 'eth_getTransactionByHash': return null
      case 'eth_getTransactionReceipt':
        return { transactionHash: params[0], blockHash: block.hash, blockNumber: '0x10', status: '0x1', logs: [], gasUsed: '0x1', cumulativeGasUsed: '0x1', effectiveGasPrice: '0x1', from: '0x' + '00'.repeat(20), to: GUARD, transactionIndex: '0x0', type: '0x2', logsBloom: '0x' + '00'.repeat(256), contractAddress: null }
      default: throw new Error(`unexpected rpc ${method}`)
    }
  })
  return { request, sent }
}

let routes

beforeEach(() => {
  jest.spyOn(globalThis, 'fetch').mockImplementation(async () => ({ ok: true, status: 200, json: async () => routes.length > 1 ? routes.shift() : routes[0] }))
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('compatibility with @tetherto/wdk-wallet-evm accounts', () => {
  test('a read-only account can quote (with network fee) but not swap', async () => {
    routes = [makeRoute(NATIVE_TOKEN)]
    const { request } = makeProvider()
    const account = new WalletAccountReadOnlyEvm('0x1111111111111111111111111111111111111111', { provider: { request } })
    const protocol = new NordsternProtocol(account)

    const quote = await protocol.quoteSwidge({ fromToken: 'native', toToken: USDC, fromTokenAmount: 10n ** 15n })

    expect(quote.fees[0]).toMatchObject({ type: 'network', amount: 200_000n * 1_000_000_000n })
    await expect(protocol.swidge({ fromToken: 'native', toToken: USDC, fromTokenAmount: 10n ** 15n })).rejects.toThrow(AccountRequiredError)
  })

  test('a full account swaps native input in one transaction', async () => {
    routes = [makeRoute(NATIVE_TOKEN)]
    const { request, sent } = makeProvider()
    const account = new WalletAccountEvm(SEED, "0'/0/0", { provider: { request } })
    const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID })

    const result = await protocol.swidge({ fromToken: 'native', toToken: USDC, fromTokenAmount: 10n ** 15n })

    expect(sent).toHaveLength(1)
    expect(result.id).toBe(`${CHAIN_ID}:${TX_HASH}`)
    await expect(protocol.getSwidgeStatus(result.id)).resolves.toMatchObject({ status: 'completed' })
    account.dispose()
  })

  test('a full account approves an ERC-20 input before swapping', async () => {
    routes = [makeRoute(WETH)]
    const { request, sent } = makeProvider()
    request.approvalFirst = true
    const account = new WalletAccountEvm(SEED, "0'/0/0", { provider: { request } })
    const protocol = new NordsternProtocol(account, { chainId: CHAIN_ID, approvalTimeout: 5_000 })

    const result = await protocol.swidge({ fromToken: WETH, toToken: USDC, fromTokenAmount: 10n ** 15n })

    expect(sent).toHaveLength(2)
    expect(result.transactions.map(t => t.type)).toEqual(['approval', 'source'])
    account.dispose()
  })
})
