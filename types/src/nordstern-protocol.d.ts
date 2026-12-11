/** @typedef {import('@tetherto/wdk-wallet').IWalletAccount} IWalletAccount */
/** @typedef {import('@tetherto/wdk-wallet').IWalletAccountReadOnly} IWalletAccountReadOnly */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeOptions} SwidgeOptions */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeQuote} SwidgeQuote */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeResult} SwidgeResult */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeFee} SwidgeFee */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeTransaction} SwidgeTransaction */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeProtocolConfig} SwidgeProtocolConfig */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeStatusOptions} SwidgeStatusOptions */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeStatusResult} SwidgeStatusResult */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeSupportedChain} SwidgeSupportedChain */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeSupportedToken} SwidgeSupportedToken */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeSupportedTokensOptions} SwidgeSupportedTokensOptions */
/** @typedef {import('./api-client.js').NordsternRoute} NordsternRoute */
/**
 * An EIP-1193 provider, or any object with an ethers-style `send(method, params)`.
 *
 * @typedef {{ request: (args: { method: string, params?: unknown[] }) => Promise<unknown> } | { send: (method: string, params: unknown[]) => Promise<unknown> }} NordsternRpcProvider
 */
/**
 * @typedef {Object} NordsternProtocolConfig
 * @property {number | bigint | string} [chainId] - The EVM chain id to swap on. If omitted, it is read from the provider (`eth_chainId`).
 * @property {string | NordsternRpcProvider} [provider] - A JSON-RPC URL or provider, used to price gas and look up transactions. Defaults to the account's provider.
 * @property {number} [defaultSlippage] - The default slippage tolerance as a decimal (e.g. 0.005 for 0.5%). Default: 0.005.
 * @property {number} [convenienceFee] - An optional fee charged to the user on top of the swap, as a decimal of the output (e.g. 0.005 for 0.5%). At most 0.1. 80% goes to `convenienceFeeRecipient`, 20% to Nordstern.
 * @property {string} [convenienceFeeRecipient] - The address that receives the integrator's share of the convenience fee. Required when `convenienceFee` is set.
 * @property {number | bigint} [maxNetworkFeeBps] - The maximum network (gas) fee, in basis points of the input amount.
 * @property {number | bigint} [maxProtocolFeeBps] - The maximum protocol fee, in basis points of the input amount.
 * @property {string} [baseUrl] - The Nordstern API base URL. Default: 'https://api.nordstern.finance'.
 * @property {string} [referrer] - The Referer header sent to the Nordstern API, which identifies the integrator. Default: 'https://wdk.tether.io'.
 * @property {string} [apiKey] - An optional Nordstern API key. Requests with a key get the project's own rate limit instead of the shared keyless limits.
 * @property {number} [timeout] - The Nordstern API request timeout, in milliseconds. Default: 20000.
 * @property {number} [approvalTimeout] - How long to wait for an approval to be mined before the swap, in milliseconds. Default: 120000.
 * @property {boolean} [skipApproval] - Never send ERC-20 approvals; for apps that manage the Guard Contract's allowance themselves. If the allowance is too low, `swidge` throws `NordsternInsufficientAllowanceError` without sending anything. Default: false.
 */
/** The address the Nordstern API uses for the chain's native token. */
export const NATIVE_TOKEN: "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
/** The recipient used for quotes when neither a recipient nor an account is given. Quotes do not depend on it. */
export const QUOTE_RECIPIENT_PLACEHOLDER: "0x000000000000000000000000000000000000dEaD";
/**
 * WDK swidge protocol for the Nordstern DEX aggregator.
 *
 * Supports same-chain, exact-in token swaps on every EVM chain Nordstern serves. Routes are split
 * across all indexed liquidity, simulated before they are returned, and executed through the
 * Nordstern Guard Contract, which enforces the minimum output on-chain.
 *
 * Cross-chain operations (`toChain` other than the source chain) and exact-out swaps
 * (`toTokenAmount`) are not supported and throw a {@link ValueError}.
 *
 * @extends {SwidgeProtocol}
 */
export default class NordsternProtocol extends SwidgeProtocol {
    /** @private */
    private static _validateConfig;
    /** @private */
    private static _validateSlippage;
    /** @private */
    private static _normalizeToken;
    /** @private */
    private static _isNative;
    /** @private */
    private static _toBigInt;
    /** @private Converts a decimal fraction to the percent string the Nordstern API expects. */
    private static _toPercent;
    /** @private */
    private static _getMinToAmount;
    /** @private True if amount / base is above maxBps basis points. */
    private static _exceedsBps;
    /** @private */
    private static _lookupPrice;
    /** @private */
    private static _encodeAddress;
    /**
     * Creates a new Nordstern swidge protocol without a wallet account (quotes and discovery only).
     *
     * @overload
     * @param {undefined} [account] - The wallet account to use to interact with the protocol.
     * @param {NordsternProtocolConfig} [config] - The Nordstern protocol configuration.
     */
    constructor(account?: undefined, config?: NordsternProtocolConfig);
    /**
     * Creates a new read-only Nordstern swidge protocol (quotes, status and discovery).
     *
     * @overload
     * @param {IWalletAccountReadOnly} account - The wallet account to use to interact with the protocol.
     * @param {NordsternProtocolConfig} [config] - The Nordstern protocol configuration.
     */
    constructor(account: IWalletAccountReadOnly, config?: NordsternProtocolConfig);
    /**
     * Creates a new Nordstern swidge protocol.
     *
     * @overload
     * @param {IWalletAccount} account - The wallet account to use to interact with the protocol.
     * @param {NordsternProtocolConfig} [config] - The Nordstern protocol configuration.
     */
    constructor(account: IWalletAccount, config?: NordsternProtocolConfig);
    /**
     * The Nordstern API client.
     *
     * @protected
     * @type {NordsternApiClient}
     */
    protected _api: NordsternApiClient;
    /** @private */
    private _chainId;
    /** @private */
    private _supportedChains;
    /**
     * Validates the options of a quote or swap.
     *
     * @protected
     * @param {SwidgeOptions} options - The swidge options.
     * @param {number} chainId - The chain id the protocol is bound to.
     * @throws {ValueError} If the options are not valid.
     */
    protected _validateOptions(options: SwidgeOptions, chainId: number): void;
    /**
     * Fetches a route, tightening the slippage if needed so the on-chain minimum meets `minAmountOut`.
     *
     * @protected
     * @param {number} chainId - The chain id.
     * @param {SwidgeOptions} options - The swidge options.
     * @param {string} recipient - The output recipient.
     * @returns {Promise<NordsternRoute>} The route.
     */
    protected _fetchRoute(chainId: number, options: SwidgeOptions, recipient: string): Promise<NordsternRoute>;
    /**
     * Maps a route to the itemised swidge fees.
     *
     * - `network`: gas, `gasEstimate × eth_gasPrice`, in the native token (left out when it cannot be priced).
     * - `protocol`: Nordstern's 20% share of the convenience fee, or zero without one, in the output token.
     * - `affiliate`: the integrator's 80% share of the convenience fee, in the output token.
     *
     * @protected
     * @param {NordsternRoute} route - The route.
     * @param {number} chainId - The chain id.
     * @param {bigint | null} networkFee - The network fee in wei, or null if unknown.
     * @returns {SwidgeFee[]} The fees.
     */
    protected _mapFees(route: NordsternRoute, chainId: number, networkFee: bigint | null): SwidgeFee[];
    /**
     * Checks the network and protocol fees against the configured limits, in basis points of the input.
     *
     * The protocol fee is in the output token, so it is compared with the gross output. The network
     * fee is in the native token: it is compared directly when the input or output is the native
     * token, and otherwise converted with Nordstern USD prices. When a needed conversion is not
     * available the swap is rejected.
     *
     * @protected
     * @param {NordsternRoute} route - The route.
     * @param {number} chainId - The chain id.
     * @param {bigint | null} networkFee - The network fee in wei, or null if unknown.
     * @param {SwidgeProtocolConfig} limits - The fee limits.
     * @throws {MaximumFeeExceededError} If a limit is exceeded or cannot be checked.
     */
    protected _assertFeeLimits(route: NordsternRoute, chainId: number, networkFee: bigint | null, limits: SwidgeProtocolConfig): Promise<void>;
    /**
     * Estimates the network fee of a route: its gas estimate times the current gas price.
     *
     * @protected
     * @param {NordsternRoute} route - The route.
     * @returns {Promise<bigint | null>} The fee in wei, or null when no provider is available.
     */
    protected _estimateNetworkFee(route: NordsternRoute): Promise<bigint | null>;
    /**
     * Returns the ERC-20 allowance of an owner towards a spender.
     *
     * @protected
     * @param {string} token - The token address.
     * @param {string} spender - The spender address.
     * @param {string} owner - The owner address.
     * @returns {Promise<bigint>} The allowance.
     */
    protected _getAllowance(token: string, spender: string, owner: string): Promise<bigint>;
    /**
     * Returns the decimals of an ERC-20 token.
     *
     * @protected
     * @param {string} token - The token address.
     * @returns {Promise<number>} The decimals.
     */
    protected _getDecimals(token: string): Promise<number>;
    /**
     * Waits until an approval transaction is mined and checks that it succeeded.
     *
     * @protected
     * @param {string} hash - The approval transaction hash.
     * @throws {NordsternApprovalError} If the approval reverted or was dropped.
     */
    protected _waitForApproval(hash: string): Promise<void>;
    /**
     * Returns the chain id: the configured one, or the provider's.
     *
     * @protected
     * @returns {Promise<number>} The chain id.
     * @throws {ValueError} If no chain id is configured and no provider is available.
     */
    protected _getChainId(): Promise<number>;
    /** @private */
    private _getProvider;
    /**
     * Sends a JSON-RPC request to the configured provider, or else the account's.
     *
     * @protected
     * @param {string} method - The JSON-RPC method.
     * @param {unknown[]} params - The parameters.
     * @returns {Promise<any>} The result.
     * @throws {ProviderRequiredError} If no provider is available.
     * @throws {ProviderError} If the request fails.
     */
    protected _rpc(method: string, params: unknown[]): Promise<any>;
}
export type IWalletAccount = import("@tetherto/wdk-wallet").IWalletAccount;
export type IWalletAccountReadOnly = import("@tetherto/wdk-wallet").IWalletAccountReadOnly;
export type SwidgeOptions = import("@tetherto/wdk-wallet/protocols").SwidgeOptions;
export type SwidgeQuote = import("@tetherto/wdk-wallet/protocols").SwidgeQuote;
export type SwidgeResult = import("@tetherto/wdk-wallet/protocols").SwidgeResult;
export type SwidgeFee = import("@tetherto/wdk-wallet/protocols").SwidgeFee;
export type SwidgeTransaction = import("@tetherto/wdk-wallet/protocols").SwidgeTransaction;
export type SwidgeProtocolConfig = import("@tetherto/wdk-wallet/protocols").SwidgeProtocolConfig;
export type SwidgeStatusOptions = import("@tetherto/wdk-wallet/protocols").SwidgeStatusOptions;
export type SwidgeStatusResult = import("@tetherto/wdk-wallet/protocols").SwidgeStatusResult;
export type SwidgeSupportedChain = import("@tetherto/wdk-wallet/protocols").SwidgeSupportedChain;
export type SwidgeSupportedToken = import("@tetherto/wdk-wallet/protocols").SwidgeSupportedToken;
export type SwidgeSupportedTokensOptions = import("@tetherto/wdk-wallet/protocols").SwidgeSupportedTokensOptions;
export type NordsternRoute = import("./api-client.js").NordsternRoute;
/**
 * An EIP-1193 provider, or any object with an ethers-style `send(method, params)`.
 */
export type NordsternRpcProvider = {
    request: (args: {
        method: string;
        params?: unknown[];
    }) => Promise<unknown>;
} | {
    send: (method: string, params: unknown[]) => Promise<unknown>;
};
export type NordsternProtocolConfig = {
    /**
     * - The EVM chain id to swap on. If omitted, it is read from the provider (`eth_chainId`).
     */
    chainId?: number | bigint | string;
    /**
     * - A JSON-RPC URL or provider, used to price gas and look up transactions. Defaults to the account's provider.
     */
    provider?: string | NordsternRpcProvider;
    /**
     * - The default slippage tolerance as a decimal (e.g. 0.005 for 0.5%). Default: 0.005.
     */
    defaultSlippage?: number;
    /**
     * - An optional fee charged to the user on top of the swap, as a decimal of the output (e.g. 0.005 for 0.5%). At most 0.1. 80% goes to `convenienceFeeRecipient`, 20% to Nordstern.
     */
    convenienceFee?: number;
    /**
     * - The address that receives the integrator's share of the convenience fee. Required when `convenienceFee` is set.
     */
    convenienceFeeRecipient?: string;
    /**
     * - The maximum network (gas) fee, in basis points of the input amount.
     */
    maxNetworkFeeBps?: number | bigint;
    /**
     * - The maximum protocol fee, in basis points of the input amount.
     */
    maxProtocolFeeBps?: number | bigint;
    /**
     * - The Nordstern API base URL. Default: 'https://api.nordstern.finance'.
     */
    baseUrl?: string;
    /**
     * - The Referer header sent to the Nordstern API, which identifies the integrator. Default: 'https://wdk.tether.io'.
     */
    referrer?: string;
    /**
     * - An optional Nordstern API key. Requests with a key get the project's own rate limit instead of the shared keyless limits.
     */
    apiKey?: string;
    /**
     * - The Nordstern API request timeout, in milliseconds. Default: 20000.
     */
    timeout?: number;
    /**
     * - How long to wait for an approval to be mined before the swap, in milliseconds. Default: 120000.
     */
    approvalTimeout?: number;
    /**
     * - Never send ERC-20 approvals; for apps that manage the Guard Contract's allowance themselves. If the allowance is too low, `swidge` throws `NordsternInsufficientAllowanceError` without sending anything. Default: false.
     */
    skipApproval?: boolean;
};
import { SwidgeProtocol } from '@tetherto/wdk-wallet/protocols';
import NordsternApiClient from './api-client.js';
