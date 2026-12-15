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

/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeSupportedChain} SwidgeSupportedChain */
/** @typedef {import('./api-client.js').NordsternRawChain} NordsternRawChain */

/**
 * Placeholder used when a chain returned by the Nordstern API is not in {@link KNOWN_CHAINS} yet.
 */
export const UNKNOWN_NATIVE_TOKEN = 'NATIVE'

/**
 * Display names and native token symbols of the chains Nordstern served when this version was released.
 * The live list comes from the Nordstern API; this table only adds what the API does not return.
 *
 * @type {Record<number, { name: string, nativeToken: string }>}
 */
export const KNOWN_CHAINS = {
  888888888: { name: 'Ancient8', nativeToken: 'ETH' },
  33139: { name: 'ApeChain', nativeToken: 'APE' },
  466: { name: 'AppChain', nativeToken: 'ETH' },
  42161: { name: 'Arbitrum', nativeToken: 'ETH' },
  42170: { name: 'Arbitrum Nova', nativeToken: 'ETH' },
  43114: { name: 'Avalanche', nativeToken: 'AVAX' },
  223: { name: 'B2', nativeToken: 'BTC' },
  8333: { name: 'B3', nativeToken: 'ETH' },
  8453: { name: 'Base', nativeToken: 'ETH' },
  4663: { name: 'Robinhood Chain', nativeToken: 'ETH' },
  4337: { name: 'Beam', nativeToken: 'BEAM' },
  80094: { name: 'Bera', nativeToken: 'BERA' },
  32520: { name: 'Bitgert', nativeToken: 'BRISE' },
  200901: { name: 'BitLayer', nativeToken: 'BTC' },
  199: { name: 'BitTorrent', nativeToken: 'BTT' },
  81457: { name: 'Blast', nativeToken: 'ETH' },
  60808: { name: 'BOB', nativeToken: 'ETH' },
  288: { name: 'Boba', nativeToken: 'ETH' },
  56: { name: 'BSC', nativeToken: 'BNB' },
  42220: { name: 'Celo', nativeToken: 'CELO' },
  88888: { name: 'Chiliz Chain', nativeToken: 'CHZ' },
  1116: { name: 'Core', nativeToken: 'CORE' },
  21000000: { name: 'Corn', nativeToken: 'BTCN' },
  7560: { name: 'Cyber', nativeToken: 'ETH' },
  5545: { name: 'Duck Chain', nativeToken: 'TON' },
  52014: { name: 'Electroneum', nativeToken: 'ETN' },
  1339: { name: 'Elysium', nativeToken: 'LAVA' },
  1: { name: 'Ethereum', nativeToken: 'ETH' },
  14: { name: 'Flare', nativeToken: 'FLR' },
  747: { name: 'Flow EVM', nativeToken: 'FLOW' },
  252: { name: 'Fraxtal', nativeToken: 'FRAX' },
  33979: { name: 'Funki', nativeToken: 'ETH' },
  16507: { name: 'Genesys', nativeToken: 'GSYS' },
  685689: { name: 'Gensyn', nativeToken: 'ETH' },
  100: { name: 'Gnosis', nativeToken: 'XDAI' },
  2345: { name: 'Goat', nativeToken: 'BTC' },
  1625: { name: 'Gravity', nativeToken: 'G' },
  177: { name: 'HashKey', nativeToken: 'HSK' },
  43111: { name: 'Hemi', nativeToken: 'ETH' },
  999: { name: 'HyperEVM', nativeToken: 'HYPE' },
  13371: { name: 'Immutable zkEVM', nativeToken: 'IMX' },
  57073: { name: 'Ink', nativeToken: 'ETH' },
  8217: { name: 'Kaia', nativeToken: 'KAIA' },
  747474: { name: 'Katana', nativeToken: 'ETH' },
  321: { name: 'KCC', nativeToken: 'KCS' },
  255: { name: 'Kroma', nativeToken: 'ETH' },
  96: { name: 'KUB', nativeToken: 'KUB' },
  59144: { name: 'Linea', nativeToken: 'ETH' },
  1135: { name: 'Lisk', nativeToken: 'ETH' },
  169: { name: 'Manta Pacific', nativeToken: 'ETH' },
  5000: { name: 'Mantle', nativeToken: 'MNT' },
  22776: { name: 'MAP Protocol', nativeToken: 'MAPO' },
  1088: { name: 'Metis', nativeToken: 'METIS' },
  185: { name: 'Mint', nativeToken: 'ETH' },
  34443: { name: 'Mode', nativeToken: 'ETH' },
  143: { name: 'Monad', nativeToken: 'MON' },
  2818: { name: 'Morph L2', nativeToken: 'ETH' },
  4078: { name: 'Muster', nativeToken: 'ETH' },
  204: { name: 'opBNB', nativeToken: 'BNB' },
  10: { name: 'Optimism', nativeToken: 'ETH' },
  322202: { name: 'Parex', nativeToken: 'PRX' },
  9745: { name: 'Plasma', nativeToken: 'XPL' },
  210425: { name: 'PlatON', nativeToken: 'LAT' },
  137: { name: 'Polygon', nativeToken: 'POL' },
  35441: { name: 'Q Network', nativeToken: 'Q' },
  813: { name: 'Qitmeer', nativeToken: 'MEER' },
  1380012617: { name: 'Rari', nativeToken: 'ETH' },
  690: { name: 'Redstone', nativeToken: 'ETH' },
  1729: { name: 'Reya', nativeToken: 'ETH' },
  2020: { name: 'Ronin', nativeToken: 'RON' },
  30: { name: 'Rootstock', nativeToken: 'RBTC' },
  12553: { name: 'RSS3 VSL', nativeToken: 'RSS3' },
  1996: { name: 'Sanko', nativeToken: 'DMT' },
  534352: { name: 'Scroll', nativeToken: 'ETH' },
  1329: { name: 'SEI V2', nativeToken: 'SEI' },
  360: { name: 'Shape', nativeToken: 'ETH' },
  109: { name: 'Shibarium', nativeToken: 'BONE' },
  1868: { name: 'Soneium', nativeToken: 'ETH' },
  19: { name: 'Songbird', nativeToken: 'SGB' },
  146: { name: 'Sonic', nativeToken: 'S' },
  1234: { name: 'Step', nativeToken: 'FITFI' },
  1514: { name: 'Story', nativeToken: 'IP' },
  55244: { name: 'Superposition', nativeToken: 'ETH' },
  5330: { name: 'Superseed', nativeToken: 'ETH' },
  1923: { name: 'Swell Chain', nativeToken: 'ETH' },
  167000: { name: 'Taiko', nativeToken: 'ETH' },
  40: { name: 'Telos', nativeToken: 'TLOS' },
  108: { name: 'ThunderCore', nativeToken: 'TT' },
  1231: { name: 'Ultron', nativeToken: 'ULX' },
  130: { name: 'Unichain', nativeToken: 'ETH' },
  1480: { name: 'Vana', nativeToken: 'VANA' },
  888: { name: 'WanChain', nativeToken: 'WAN' },
  1111: { name: 'WEMIX', nativeToken: 'WEMIX' },
  480: { name: 'World Chain', nativeToken: 'ETH' },
  50: { name: 'XDC', nativeToken: 'XDC' },
  16661: { name: 'ZeroG', nativeToken: '0G' },
  48900: { name: 'Zircuit', nativeToken: 'ETH' },
  7777777: { name: 'Zora', nativeToken: 'ETH' }
}

/**
 * Converts a chain returned by the Nordstern API into a swidge supported chain.
 *
 * @param {NordsternRawChain} raw - The chain, as returned by the API.
 * @returns {SwidgeSupportedChain} The chain with its display name, `'evm'` type and native token symbol.
 */
export function toSupportedChain (raw) {
  const id = Number(raw.ChainID)
  const known = KNOWN_CHAINS[id]
  const apiName = String(raw.ChainName ?? id)

  return {
    id,
    name: known?.name ?? apiName.charAt(0).toUpperCase() + apiName.slice(1),
    type: 'evm',
    nativeToken: known?.nativeToken ?? UNKNOWN_NATIVE_TOKEN
  }
}
