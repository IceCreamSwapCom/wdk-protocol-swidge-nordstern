/**
 * Reasons specific to the Nordstern module, used on {@link SwidgeError} sub-classes.
 */
export type NordsternErrorReason = string;
export namespace NordsternErrorReason {
    let NO_ROUTE: string;
    let APPROVAL_FAILED: string;
    let INSUFFICIENT_ALLOWANCE: string;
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
    constructor(message: string, options?: ErrorOptions);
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
    constructor(message: string, options?: ErrorOptions);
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
    constructor(message: string, options?: ErrorOptions & {
        spender?: string;
        allowance?: bigint;
        required?: bigint;
    });
    /**
     * The address that needs the allowance (the Nordstern Guard Contract).
     *
     * @type {string | undefined}
     */
    spender: string | undefined;
    /**
     * The current allowance, in the input token's base units.
     *
     * @type {bigint | undefined}
     */
    allowance: bigint | undefined;
    /**
     * The allowance the swap needs, in the input token's base units.
     *
     * @type {bigint | undefined}
     */
    required: bigint | undefined;
}
import { SwidgeError } from '@tetherto/wdk-wallet/protocols';
