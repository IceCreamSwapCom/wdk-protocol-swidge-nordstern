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

import { describe, expect, test } from '@jest/globals'

import * as wallet from '@tetherto/wdk-wallet'
import * as protocols from '@tetherto/wdk-wallet/protocols'

import * as nordstern from '../index.js'

describe('@nordstern-finance/wdk-protocol-swidge-nordstern', () => {
  test.each([
    'AccountRequiredError',
    'BridgeError',
    'BridgeErrorReason',
    'DisposalError',
    'IBridgeProtocol',
    'ISwapProtocol',
    'ISwidgeProtocol',
    'InvalidTokenError',
    'MaximumFeeExceededError',
    'NoSuchElementError',
    'NotImplementedError',
    'ProviderError',
    'ProviderRequiredError',
    'ReadOnlyAccountRequiredError',
    'SwapError',
    'SwapErrorReason',
    'SwidgeError',
    'SwidgeErrorReason',
    'SwidgeProtocol',
    'ValueError',
    'WdkError'
  ])('should re-export %s from @tetherto/wdk-wallet/protocols', (name) => {
    expect(nordstern[name]).toBe(protocols[name])
  })

  test('should re-export ProviderErrorReason from @tetherto/wdk-wallet', () => {
    expect(nordstern.ProviderErrorReason).toBe(wallet.ProviderErrorReason)
  })

  test('should export a protocol that extends SwidgeProtocol', () => {
    expect(nordstern.default.prototype).toBeInstanceOf(nordstern.SwidgeProtocol)
  })

  test('should export the protocol as default and by name', () => {
    expect(nordstern.NordsternProtocol).toBe(nordstern.default)
  })

  test('should export the native token address and the quote recipient placeholder', () => {
    expect(nordstern.NATIVE_TOKEN).toBe('0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE')
    expect(nordstern.QUOTE_RECIPIENT_PLACEHOLDER).toBe('0x000000000000000000000000000000000000dEaD')
  })

  test('should export the Nordstern error reasons', () => {
    expect(nordstern.NordsternErrorReason).toEqual({ NO_ROUTE: 'NO_ROUTE', APPROVAL_FAILED: 'APPROVAL_FAILED', INSUFFICIENT_ALLOWANCE: 'INSUFFICIENT_ALLOWANCE' })
  })

  test('should export the Nordstern error classes as swidge errors', () => {
    for (const name of ['NordsternApprovalError', 'NordsternInsufficientAllowanceError', 'NordsternNoRouteError']) {
      expect(nordstern[name].prototype).toBeInstanceOf(nordstern.SwidgeError)
    }
  })
})
