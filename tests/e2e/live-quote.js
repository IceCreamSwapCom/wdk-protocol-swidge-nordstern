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

// Live checks against the Nordstern API.
//
//   node tests/e2e/live-quote.js
//     Quotes without a wallet on Base and Arbitrum, and lists the supported chains.
//
//   E2E_SWAP=1 WDK_SEED_PHRASE="..." [E2E_RPC=https://mainnet.base.org] node tests/e2e/live-quote.js
//     Also swaps 0.0001 ETH to USDC on Base from account 0 of the seed phrase, then
//     swaps the USDC back (exercising the approval path) and polls both statuses.
//     Set the seed phrase in your own shell; never commit it.

import NordsternProtocol from '../../index.js'

const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const ARB_USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'
const ARB_WETH = '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1'
const BASE_RPC = process.env.E2E_RPC ?? 'https://mainnet.base.org'

function show (label, quote) {
  console.log(label, {
    fromTokenAmount: quote.fromTokenAmount.toString(),
    toTokenAmount: quote.toTokenAmount.toString(),
    toTokenAmountMin: quote.toTokenAmountMin.toString(),
    fees: quote.fees.map(f => `${f.type}:${f.amount}`)
  })
}

const chains = await new NordsternProtocol().getSupportedChains()
console.log(`supported chains: ${chains.length}`, chains.filter(c => c.nativeToken === 'NATIVE').map(c => c.id))

const base = new NordsternProtocol(undefined, { chainId: 8453, provider: BASE_RPC })
show('base 0.01 ETH -> USDC (no account, placeholder recipient)', await base.quoteSwidge({ fromToken: 'native', toToken: BASE_USDC, fromTokenAmount: 10n ** 16n }))

const arbitrum = new NordsternProtocol(undefined, { chainId: 42161 })
show('arbitrum 100 USDC -> WETH (no provider, no network fee)', await arbitrum.quoteSwidge({ fromToken: ARB_USDC, toToken: ARB_WETH, fromTokenAmount: 100_000_000n, slippage: 0.01 }))

try {
  await arbitrum.quoteSwidge({ fromToken: ARB_USDC, toToken: ARB_WETH, fromTokenAmount: 1n, toChain: 8453 })
} catch (error) {
  console.log('cross-chain rejected as expected:', error.name)
}

if (process.env.E2E_SWAP === '1') {
  const { default: WalletManagerEvm } = await import('@tetherto/wdk-wallet-evm')

  const wallet = new WalletManagerEvm(process.env.WDK_SEED_PHRASE, { provider: BASE_RPC })
  const account = await wallet.getAccount(0)
  const nordstern = new NordsternProtocol(account, { chainId: 8453, maxNetworkFeeBps: 500 })

  async function waitFor (id) {
    for (let i = 0; i < 60; i++) {
      try {
        const { status } = await nordstern.getSwidgeStatus(id)
        if (status !== 'pending') return status
      } catch (error) {
        // A load-balanced RPC may not know a just-sent transaction yet.
        if (error.name !== 'NoSuchElementError') throw error
      }
      await new Promise(resolve => setTimeout(resolve, 2000))
    }
    return 'pending (timed out)'
  }

  console.log('account', await account.getAddress())

  const buy = await nordstern.swidge({ fromToken: 'native', toToken: BASE_USDC, fromTokenAmount: 10n ** 14n })
  console.log('ETH -> USDC', buy.id, await waitFor(buy.id))

  const sell = await nordstern.swidge({ fromToken: BASE_USDC, toToken: 'native', fromTokenAmount: buy.toTokenAmountMin })
  console.log('USDC -> ETH', sell.id, sell.transactions.map(t => t.type), await waitFor(sell.id))

  wallet.dispose()
}
