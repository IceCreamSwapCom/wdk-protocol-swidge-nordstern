/**
 * Reasons specific to the Nordstern module, used on {@link SwidgeError} sub-classes.
 */
export type NordsternErrorReason = string;
export namespace NordsternErrorReason {
    let NO_ROUTE: string;
    let APPROVAL_FAILED: string;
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
import { SwidgeError } from '@tetherto/wdk-wallet/protocols';
