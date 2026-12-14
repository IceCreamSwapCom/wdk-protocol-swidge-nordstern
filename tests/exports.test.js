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

describe('package exports', () => {
  test.each([
    'AccountRequiredError',
    'InvalidTokenError',
    'ISwidgeProtocol',
    'MaximumFeeExceededError',
    'NoSuchElementError',
    'NotImplementedError',
    'ProviderError',
    'ProviderRequiredError',
    'SwapError',
    'SwapErrorReason',
    'SwidgeError',
    'SwidgeErrorReason',
    'SwidgeProtocol',
    'ValueError'
  ])('should re-export %s from @tetherto/wdk-wallet/protocols', (name) => {
    expect(nordstern[name]).toBe(protocols[name])
  })

  test('should re-export ProviderErrorReason from @tetherto/wdk-wallet', () => {
    expect(nordstern.ProviderErrorReason).toBe(wallet.ProviderErrorReason)
  })

  test('should export a protocol that extends SwidgeProtocol', () => {
    expect(nordstern.default.prototype).toBeInstanceOf(nordstern.SwidgeProtocol)
  })
})
