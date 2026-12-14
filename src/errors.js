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

import { SwidgeError } from '@tetherto/wdk-wallet/protocols'

/**
 * Reasons specific to the Nordstern module, used on {@link SwidgeError} sub-classes.
 *
 * @readonly
 * @enum {string}
 */
export const NordsternErrorReason = {
  /**
   * The Nordstern API found no route for the pair and amount, or the route reverted in simulation.
   */
  NO_ROUTE: 'NO_ROUTE',
  /**
   * The ERC-20 approval transaction that precedes the swap reverted or was dropped.
   */
  APPROVAL_FAILED: 'APPROVAL_FAILED',
  /**
   * `skipApproval` is set and the wallet has not approved enough of the input token for the swap.
   */
  INSUFFICIENT_ALLOWANCE: 'INSUFFICIENT_ALLOWANCE'
}

/**
 * Thrown when the Nordstern API cannot find a route (HTTP 422).
 * Retrying with the same inputs will not help; changing the pair or amount might.
 */
export class NordsternNoRouteError extends SwidgeError {
  /**
   * Creates a new no route error.
   *
   * @param {string} message - The error's message, as returned by the Nordstern API.
   * @param {ErrorOptions} [options] - The error's options.
   */
  constructor (message, options = {}) {
    super(message, { ...options, reason: NordsternErrorReason.NO_ROUTE })

    this.name = 'NordsternNoRouteError'
  }
}

/**
 * Thrown when the ERC-20 approval that precedes a swap fails.
 */
export class NordsternApprovalError extends SwidgeError {
  /**
   * Creates a new approval error.
   *
   * @param {string} message - The error's message.
   * @param {ErrorOptions} [options] - The error's options.
   */
  constructor (message, options = {}) {
    super(message, { ...options, reason: NordsternErrorReason.APPROVAL_FAILED })

    this.name = 'NordsternApprovalError'
  }
}

/**
 * Thrown when `skipApproval` is set and the Guard Contract's allowance is lower than the input amount.
 * No transaction is sent. Approve the input token for the spender, then retry.
 */
export class NordsternInsufficientAllowanceError extends SwidgeError {
  /**
   * Creates a new insufficient allowance error.
   *
   * @param {string} message - The error's message.
   * @param {ErrorOptions & { spender?: string, allowance?: bigint, required?: bigint }} [options] - The error's options.
   */
  constructor (message, options = {}) {
    const { spender, allowance, required, ...rest } = options

    super(message, { ...rest, reason: NordsternErrorReason.INSUFFICIENT_ALLOWANCE })

    this.name = 'NordsternInsufficientAllowanceError'

    /**
     * The address that needs the allowance (the Nordstern Guard Contract).
     *
     * @type {string | undefined}
     */
    this.spender = spender

    /**
     * The current allowance, in the input token's base units.
     *
     * @type {bigint | undefined}
     */
    this.allowance = allowance

    /**
     * The allowance the swap needs, in the input token's base units.
     *
     * @type {bigint | undefined}
     */
    this.required = required
  }
}
