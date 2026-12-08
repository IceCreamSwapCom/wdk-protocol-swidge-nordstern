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

// Swaps on a local Base fork through @tetherto/wdk core, with live Nordstern routes and no real funds.
//
//   anvil --fork-url https://mainnet.base.org            (any Base RPC; leave it running)
//   node tests/e2e/fork-swap.js                          (FORK_RPC defaults to http://127.0.0.1:8545)
//
// A fresh random seed phrase is generated for each run and funded with anvil_setBalance, so no
// real wallet or key is involved. The wallet talks to anvil through a small local proxy that answers
// eth_maxPriorityFeePerGas and eth_gasPrice like Base mainnet (0.001 gwei tip): anvil's 1 gwei
// default tip is ~170x Base's, which trips fee limits and gas-price checks in some pools. The script swaps 0.01 ETH to USDC (native input, no approval),
// then all of that USDC back to ETH (ERC-20 input: approval, fresh route, swap), checks the
// status and the balances after each swap, and exits non-zero on any failure.

import http from 'node:http'

import WDK from '@tetherto/wdk'
import WalletManagerEvm from '@tetherto/wdk-wallet-evm'

import NordsternProtocol from '../../index.js'

const FORK_RPC = process.env.FORK_RPC ?? 'http://127.0.0.1:8545'
const CHAIN_ID = 8453
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const AMOUNT_IN = 10n ** 16n // 0.01 ETH
const BASE_TIP = 1_000_000n // 0.001 gwei, what Base mainnet answers to eth_maxPriorityFeePerGas

async function rpc (method, params) {
  const response = await fetch(FORK_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  })
  const body = await response.json()
  if (body.error) throw new Error(`${method}: ${body.error.message}`)
  return body.result
}

function check (condition, message) {
  if (!condition) throw new Error(`CHECK FAILED: ${message}`)
  console.log(`  ok: ${message}`)
}

async function waitForStatus (nordstern, id) {
  for (let i = 0; i < 30; i++) {
    const { status } = await nordstern.getSwidgeStatus(id)
    if (status !== 'pending') return status
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  return 'pending'
}

// Forwards JSON-RPC to anvil, rewriting the two fee suggestions to Base mainnet levels.
async function startFeeProxy () {
  const toHex = (n) => '0x' + n.toString(16)

  async function rewrite (call, result) {
    if (call.method === 'eth_maxPriorityFeePerGas') return toHex(BASE_TIP)
    if (call.method === 'eth_gasPrice') {
      const block = await rpc('eth_getBlockByNumber', ['latest', false])
      return toHex(BigInt(block.baseFeePerGas) + BASE_TIP)
    }
    return result
  }

  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', async () => {
      try {
        const upstream = await fetch(FORK_RPC, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
        const reply = await upstream.json()
        const calls = JSON.parse(body)
        if (Array.isArray(reply)) {
          for (const item of reply) {
            const call = calls.find(c => c.id === item.id)
            if (call && item.result !== undefined) item.result = await rewrite(call, item.result)
          }
        } else if (reply.result !== undefined) {
          reply.result = await rewrite(calls, reply.result)
        }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(reply))
      } catch (error) {
        res.writeHead(502)
        res.end(String(error))
      }
    })
  })

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return { server, url: `http://127.0.0.1:${server.address().port}` }
}

const chainId = Number(BigInt(await rpc('eth_chainId', [])))
check(chainId === CHAIN_ID, `fork chain id is ${CHAIN_ID} (got ${chainId})`)

// Oracle feeds stop updating on a fork while anvil's clock follows the wall clock, so pools with a
// staleness check revert after a few seconds. Pin the fork's clock to the fork block, plus 1 s a block.
const forkBlock = await rpc('eth_getBlockByNumber', ['latest', false])
await rpc('evm_setNextBlockTimestamp', [Number(BigInt(forkBlock.timestamp)) + 1])
await rpc('anvil_setBlockTimestampInterval', [1])
console.log('fork block', Number(BigInt(forkBlock.number)), 'clock pinned to its timestamp')

const proxy = await startFeeProxy()

const wdk = new WDK(WDK.getRandomSeedPhrase())
  .registerWallet('base', WalletManagerEvm, { provider: proxy.url })
  .registerProtocol('base', 'nordstern', NordsternProtocol, { chainId: CHAIN_ID, maxNetworkFeeBps: 100 })

try {
  const account = await wdk.getAccount('base', 0)
  const address = await account.getAddress()
  await rpc('anvil_setBalance', [address, '0x' + (10n ** 18n).toString(16)])
  console.log('test account', address, 'funded with 1 ETH on the fork')

  const nordstern = account.getSwidgeProtocol('nordstern')
  check(nordstern instanceof NordsternProtocol, 'WDK core returns the Nordstern swidge protocol')

  // 1. ETH -> USDC
  console.log('\n1. 0.01 ETH -> USDC')
  const quote = await nordstern.quoteSwidge({ fromToken: 'native', toToken: USDC, fromTokenAmount: AMOUNT_IN, slippage: 0.01 })
  console.log('  quote', { toTokenAmount: quote.toTokenAmount, toTokenAmountMin: quote.toTokenAmountMin, fees: quote.fees.map(f => `${f.type}:${f.amount}`) })

  const usdcBefore = await account.getTokenBalance(USDC)
  const buy = await nordstern.swidge({ fromToken: 'native', toToken: USDC, fromTokenAmount: AMOUNT_IN, slippage: 0.01 })
  console.log('  sent', buy.id, buy.transactions.map(t => t.type))
  check(await waitForStatus(nordstern, buy.id) === 'completed', 'swap status is completed')

  const usdcReceived = (await account.getTokenBalance(USDC)) - usdcBefore
  console.log('  received', usdcReceived, 'USDC base units')
  check(usdcReceived >= buy.toTokenAmountMin, `received >= toTokenAmountMin (${buy.toTokenAmountMin})`)

  // 2. USDC -> ETH (approval path)
  console.log('\n2. all USDC -> ETH')
  const ethBefore = await account.getBalance()
  const sell = await nordstern.swidge({ fromToken: USDC, toToken: 'native', fromTokenAmount: usdcReceived, slippage: 0.01 })
  console.log('  sent', sell.id, sell.transactions.map(t => t.type))
  check(sell.transactions.map(t => t.type).join(',') === 'approval,source', 'approval sent before the swap')
  check(await waitForStatus(nordstern, sell.id) === 'completed', 'swap status is completed')
  check(await account.getTokenBalance(USDC) === usdcBefore, 'all received USDC was spent')

  const ethAfter = await account.getBalance()
  console.log('  ETH balance change', ethAfter - ethBefore, 'wei (output minus gas of approval and swap)')
  check(ethAfter > ethBefore, 'ETH balance went up')

  console.log('\nFORK SWAP PASSED')
} finally {
  wdk.dispose()
  proxy.server.close()
}
