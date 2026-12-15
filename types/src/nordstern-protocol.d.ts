/** @typedef {import('@tetherto/wdk-wallet').IWalletAccount} IWalletAccount */
/** @typedef {import('@tetherto/wdk-wallet').IWalletAccountReadOnly} IWalletAccountReadOnly */
/** @typedef {import('@tetherto/wdk-wallet').DisposalError} DisposalError */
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
/** @typedef {import('./errors.js').NordsternNoRouteError} NordsternNoRouteError */
/**
 * An EIP-1193 provider, or any object with an ethers-style `send(method, params)`.
 *
 * @typedef {{ request: (args: { method: string, params?: unknown[] }) => Promise<unknown> } | { send: (method: string, params: unknown[]) => Promise<unknown> }} NordsternRpcProvider
 */
/**
 * The configuration of the Nordstern swidge protocol.
 *
 * @typedef {Object} NordsternProtocolConfig
 * @property {number | bigint | string} [chainId] - The EVM chain id to swap on. If omitted, it is read from the provider (`eth_chainId`).
 * @property {string | NordsternRpcProvider} [provider] - A JSON-RPC URL or provider, used to price gas and look up transactions. Defaults to the account's provider.
 * @property {number} [defaultSlippage] - The default slippage tolerance as a decimal (e.g. 0.005 for 0.5%). Default: 0.005.
 * @property {number} [convenienceFee] - An optional fee charged to the user on top of the swap, as a decimal of the output (e.g. 0.005 for 0.5%). At most 0.1. 80% goes to `convenienceFeeRecipient`, 20% to Nordstern.
 * @property {string} [convenienceFeeRecipient] - The address that receives the integrator's share of the convenience fee. Required when `convenienceFee` is greater than 0.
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
    /**
     * Converts a decimal fraction to the percent string the Nordstern API expects.
     *
     * @private
     */
    private static _toPercent;
    /** @private */
    private static _getMinToAmount;
    /**
     * True if amount / base is above maxBps basis points.
     *
     * @private
     */
    private static _exceedsBps;
    /** @private */
    private static _lookupPrice;
    /** @private */
    private static _encodeAddress;
    /**
     * Creates a new Nordstern swidge protocol without a wallet account (quotes, discovery, and status when `config.provider` is set).
     *
     * @overload
     * @param {undefined} [account] - The wallet account to use to interact with the protocol.
     * @param {NordsternProtocolConfig} [config] - The Nordstern protocol configuration.
     * @throws {ValueError} If `chainId` is not a positive number.
     * @throws {ValueError} If `defaultSlippage` is not a decimal between 0 and 1.
     * @throws {ValueError} If `convenienceFee` is not a number between 0 and 0.1.
     * @throws {ValueError} If `convenienceFee` is greater than 0 and `convenienceFeeRecipient` is not a valid address.
     * @throws {ValueError} If `maxNetworkFeeBps` or `maxProtocolFeeBps` is not a non-negative number.
     */
    constructor(account?: undefined, config?: NordsternProtocolConfig);
    /**
     * Creates a new read-only Nordstern swidge protocol (quotes, status and discovery).
     *
     * @overload
     * @param {IWalletAccountReadOnly} account - The wallet account to use to interact with the protocol.
     * @param {NordsternProtocolConfig} [config] - The Nordstern protocol configuration.
     * @throws {ValueError} If `chainId` is not a positive number.
     * @throws {ValueError} If `defaultSlippage` is not a decimal between 0 and 1.
     * @throws {ValueError} If `convenienceFee` is not a number between 0 and 0.1.
     * @throws {ValueError} If `convenienceFee` is greater than 0 and `convenienceFeeRecipient` is not a valid address.
     * @throws {ValueError} If `maxNetworkFeeBps` or `maxProtocolFeeBps` is not a non-negative number.
     */
    constructor(account: IWalletAccountReadOnly, config?: NordsternProtocolConfig);
    /**
     * Creates a new Nordstern swidge protocol.
     *
     * @overload
     * @param {IWalletAccount} account - The wallet account to use to interact with the protocol.
     * @param {NordsternProtocolConfig} [config] - The Nordstern protocol configuration.
     * @throws {ValueError} If `chainId` is not a positive number.
     * @throws {ValueError} If `defaultSlippage` is not a decimal between 0 and 1.
     * @throws {ValueError} If `convenienceFee` is not a number between 0 and 0.1.
     * @throws {ValueError} If `convenienceFee` is greater than 0 and `convenienceFeeRecipient` is not a valid address.
     * @throws {ValueError} If `maxNetworkFeeBps` or `maxProtocolFeeBps` is not a non-negative number.
     */
    constructor(account: IWalletAccount, config?: NordsternProtocolConfig);
    /**
     * The Nordstern protocol configuration.
     *
     * @protected
     * @type {NordsternProtocolConfig}
     */
    protected _config: NordsternProtocolConfig;
    /**
     * The Nordstern API client.
     *
     * @private
     * @type {NordsternApiClient}
     */
    private _api;
    /** @private */
    private _chainId;
    /** @private */
    private _supportedChains;
    /**
     * Quotes the estimated costs and output of a swidge operation.
     * Returns a non-binding quote; the actual execution is performed by {@link swidge}.
     *
     * Nordstern quotes same-chain, exact-in swaps only.
     * Works without an account. The network fee is included when a provider is available (the
     * account's, or `config.provider`). Without a provider, or when gas cannot be priced, the
     * network fee is left out.
     *
     * @param {SwidgeOptions} options - The swidge options.
     * @returns {Promise<SwidgeQuote>} The quoted swidge details.
     * @throws {ValueError} If the options are not valid.
     * @throws {ValueError} If `toChain` differs from the source chain.
     * @throws {ValueError} If `toTokenAmount` is set (exact-out).
     * @throws {ValueError} If no chain id is configured and no provider is available.
     * @throws {ValueError} If no chain id is configured and `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
     * @throws {ValueError} If the Nordstern API rejects the request parameters.
     * @throws {ValueError} If the Nordstern API does not serve the chain.
     * @throws {InvalidTokenError} If the from or to token is not a valid address.
     * @throws {ProviderError} If the Nordstern API fails, or the RPC provider fails to return the chain id.
     * @throws {NordsternNoRouteError} If no route is found (reason `NO_ROUTE`).
     * @throws {SwidgeError} If `minAmountOut` is above the best route's guaranteed output (reason `COULD_NOT_MET_THRESHOLD`).
     */
    quoteSwidge(options: SwidgeOptions): Promise<SwidgeQuote>;
    /**
     * Executes a swidge operation.
     *
     * Nordstern executes same-chain, exact-in swaps only.
     * If the input is an ERC-20 token and the Guard Contract's allowance is too low, the method first
     * approves exactly the input amount and waits for the approval to be mined, then fetches a fresh
     * route and sends the swap. Fee limits are checked before the approval and again before the swap.
     * With `skipApproval`, no approval is sent; a too-low allowance throws before anything is sent.
     * An error thrown after an approval was sent carries `transactions`, the transactions sent so far.
     *
     * @param {SwidgeOptions} options - The swidge options.
     * @param {SwidgeProtocolConfig} [config] - Per-call overrides of `maxNetworkFeeBps` and `maxProtocolFeeBps`.
     * @returns {Promise<SwidgeResult>} The swidge execution result. Its id is `'<chainId>:<swapTxHash>'`.
     * @throws {AccountRequiredError} If the protocol was not created with a full wallet account.
     * @throws {ValueError} If the options are not valid.
     * @throws {ValueError} If `toChain` differs from the source chain.
     * @throws {ValueError} If `toTokenAmount` is set (exact-out).
     * @throws {ValueError} If no chain id is configured and no provider is available.
     * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
     * @throws {ValueError} If the Nordstern API rejects the request parameters.
     * @throws {ValueError} If the Nordstern API does not serve the chain.
     * @throws {ValueError} If an approval is needed and the wallet account cannot approve ERC-20 tokens.
     * @throws {InvalidTokenError} If the from or to token is not a valid address.
     * @throws {ProviderError} If the Nordstern API or the RPC provider fails.
     * @throws {ProviderRequiredError} If the wallet account is not connected to a provider.
     * @throws {DisposalError} If the wallet account has been disposed.
     * @throws {MaximumFeeExceededError} If the approval or swap transaction costs more than the wallet account's `transactionMaxFee`.
     * @throws {MaximumFeeExceededError} If a fee exceeds `maxNetworkFeeBps` or `maxProtocolFeeBps`.
     * @throws {MaximumFeeExceededError} If the network fee cannot be estimated or converted, so `maxNetworkFeeBps` cannot be checked.
     * @throws {NordsternNoRouteError} If no route is found (reason `NO_ROUTE`).
     * @throws {SwidgeError} If `minAmountOut` is above the best route's guaranteed output (reason `COULD_NOT_MET_THRESHOLD`).
     * @throws {NordsternApprovalError} If the approval reverts or is dropped.
     * @throws {NordsternApprovalError} If the approval is not mined within `approvalTimeout`.
     * @throws {NordsternInsufficientAllowanceError} If `skipApproval` is set and the allowance is too low.
     */
    swidge(options: SwidgeOptions, config?: SwidgeProtocolConfig): Promise<SwidgeResult>;
    /**
     * Retrieves the current status of an in-flight swidge.
     *
     * A Nordstern swap is a single same-chain transaction, so the status is read from the chain:
     * `pending` until it is mined, then `completed` (output delivered) or `failed` (reverted, or dropped when the wallet account reports it).
     *
     * @param {string} id - The id returned by {@link swidge} (`'<chainId>:<txHash>'`), or a bare transaction hash.
     * @param {SwidgeStatusOptions} [options] - `fromChain` is used when `id` is a bare transaction hash.
     * @returns {Promise<SwidgeStatusResult>} The current status.
     * @throws {ValueError} If the id is not valid.
     * @throws {ValueError} If the id, or `options.fromChain` for a bare hash, names another chain than this protocol's.
     * @throws {ValueError} If no chain id is configured and no provider is available.
     * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
     * @throws {ProviderError} If the RPC provider fails to return the transaction or the chain id.
     * @throws {NoSuchElementError} If the network has no transaction with this hash.
     * @throws {ProviderRequiredError} If the wallet account is not connected to a provider.
     * @throws {ProviderRequiredError} If `config.chainId` is set and neither a wallet account nor `config.provider` is given.
     */
    getSwidgeStatus(id: string, options?: SwidgeStatusOptions): Promise<SwidgeStatusResult>;
    /**
     * Retrieves the chains supported by the provider for swidge operations.
     *
     * The list is fetched from the Nordstern API and cached per instance.
     *
     * @returns {Promise<SwidgeSupportedChain[]>} The supported chains.
     * @throws {ProviderError} If the Nordstern API cannot be reached or fails.
     * @throws {ValueError} If the Nordstern API rejects the request.
     */
    getSupportedChains(): Promise<SwidgeSupportedChain[]>;
    /**
     * Retrieves the tokens supported by the provider for swidge operations.
     *
     * Not implemented: Nordstern routes any token with indexed liquidity by its address and has no
     * token list. Pass token addresses directly to {@link quoteSwidge} and {@link swidge}.
     *
     * @param {SwidgeSupportedTokensOptions} [options] - Optional filters for chain- or route-scoped token discovery. Ignored: Nordstern has no token list.
     * @returns {Promise<SwidgeSupportedToken[]>} Never returns.
     * @throws {NotImplementedError} Always: Nordstern has no token list.
     */
    getSupportedTokens(options?: SwidgeSupportedTokensOptions): Promise<SwidgeSupportedToken[]>;
    /**
     * Validates the options of a quote or swap.
     *
     * @protected
     * @param {SwidgeOptions} options - The swidge options.
     * @param {number} chainId - The chain id the protocol is bound to.
     * @returns {void} Returns normally when the options are valid.
     * @throws {ValueError} If the options are not valid.
     * @throws {ValueError} If `toChain` differs from `chainId`.
     * @throws {ValueError} If `toTokenAmount` is set (exact-out).
     */
    protected _validateOptions(options: SwidgeOptions, chainId: number): void;
    /**
     * Fetches a route, tightening the slippage if needed so the on-chain minimum meets `minAmountOut`.
     *
     * @protected
     * @param {number} chainId - The chain to swap on.
     * @param {SwidgeOptions} options - The swidge options.
     * @param {string} recipient - The address that receives the output.
     * @returns {Promise<NordsternRoute>} The best route, whose on-chain minimum meets `minAmountOut` when it is set.
     * @throws {InvalidTokenError} If the from or to token is not a valid address.
     * @throws {ValueError} If the Nordstern API rejects the request parameters.
     * @throws {ValueError} If the Nordstern API does not serve the chain.
     * @throws {ProviderError} If the Nordstern API cannot be reached or fails.
     * @throws {NordsternNoRouteError} If no route is found (reason `NO_ROUTE`).
     * @throws {SwidgeError} If `minAmountOut` is above the best route's guaranteed output (reason `COULD_NOT_MET_THRESHOLD`).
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
     * @param {NordsternRoute} route - The route returned by the Nordstern API.
     * @param {number} chainId - The chain the fees are paid on.
     * @param {bigint | null} networkFee - The network fee in wei, or null if unknown.
     * @returns {SwidgeFee[]} The `network` (when known), `protocol` and, with a convenience fee, `affiliate` fees.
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
     * @param {NordsternRoute} route - The route returned by the Nordstern API.
     * @param {number} chainId - The chain the fees are paid on.
     * @param {bigint | null} networkFee - The network fee in wei, or null if unknown.
     * @param {SwidgeProtocolConfig} limits - The `maxNetworkFeeBps` and `maxProtocolFeeBps` limits to enforce.
     * @returns {Promise<void>} Resolves when both fees are within their limits.
     * @throws {MaximumFeeExceededError} If a fee exceeds its limit.
     * @throws {MaximumFeeExceededError} If the network fee cannot be estimated or converted, so `maxNetworkFeeBps` cannot be checked.
     */
    protected _assertFeeLimits(route: NordsternRoute, chainId: number, networkFee: bigint | null, limits: SwidgeProtocolConfig): Promise<void>;
    /**
     * Estimates the network fee of a route: its gas estimate times the current gas price.
     *
     * @protected
     * @param {NordsternRoute} route - The route returned by the Nordstern API.
     * @returns {Promise<bigint | null>} The fee in wei, or null when no provider is available.
     * @throws {ProviderError} If the gas price request fails.
     * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
     */
    protected _estimateNetworkFee(route: NordsternRoute): Promise<bigint | null>;
    /**
     * Returns the ERC-20 allowance of an owner towards a spender.
     *
     * @protected
     * @param {string} token - The ERC-20 token's contract address.
     * @param {string} spender - The address allowed to spend the tokens.
     * @param {string} owner - The address that holds the tokens.
     * @returns {Promise<bigint>} The allowance, in the token's base units.
     * @throws {ProviderRequiredError} If the wallet account's `getAllowance` needs a provider and the account is not connected to one.
     * @throws {ProviderRequiredError} If the wallet account has no `getAllowance` and no RPC provider is available.
     * @throws {ProviderError} If the allowance request fails.
     * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
     */
    protected _getAllowance(token: string, spender: string, owner: string): Promise<bigint>;
    /**
     * Returns the decimals of an ERC-20 token.
     *
     * @protected
     * @param {string} token - The ERC-20 token's contract address.
     * @returns {Promise<number>} The number of decimals of the token's base unit.
     * @throws {ProviderRequiredError} If no RPC provider is available.
     * @throws {ProviderError} If the decimals request fails.
     * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
     */
    protected _getDecimals(token: string): Promise<number>;
    /**
     * Waits until an approval transaction is mined and checks that it succeeded.
     *
     * @protected
     * @param {string} hash - The approval transaction hash.
     * @returns {Promise<void>} Resolves once the approval is mined and succeeded.
     * @throws {NordsternApprovalError} If the approval reverted or was dropped.
     * @throws {NordsternApprovalError} If the approval is not mined within `approvalTimeout`.
     * @throws {ProviderRequiredError} If no provider is available to read the approval's status.
     * @throws {ProviderError} If a request for the approval's status fails.
     * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
     */
    protected _waitForApproval(hash: string): Promise<void>;
    /**
     * Returns the chain id: the configured one, or the provider's.
     *
     * @protected
     * @returns {Promise<number>} The EVM chain id the protocol swaps on.
     * @throws {ValueError} If no chain id is configured and no provider is available.
     * @throws {ProviderError} If the chain id request fails.
     * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
     */
    protected _getChainId(): Promise<number>;
    /** @private */
    private _getProvider;
    /**
     * Sends a JSON-RPC request to the configured provider, or else the account's.
     *
     * @protected
     * @param {string} method - The JSON-RPC method, e.g. `eth_call`.
     * @param {unknown[]} params - The JSON-RPC parameters of the method.
     * @returns {Promise<any>} The JSON-RPC `result` field of the response.
     * @throws {ProviderRequiredError} If no provider is available.
     * @throws {ProviderError} If a request to a JSON-RPC URL fails or returns an error. Errors of EIP-1193 or `send` providers are passed through.
     * @throws {ValueError} If `config.provider` is not a JSON-RPC URL, an EIP-1193 provider, or an object with `send(method, params)`.
     */
    protected _rpc(method: string, params: unknown[]): Promise<any>;
}
export type IWalletAccount = import("@tetherto/wdk-wallet").IWalletAccount;
export type IWalletAccountReadOnly = import("@tetherto/wdk-wallet").IWalletAccountReadOnly;
export type DisposalError = import("@tetherto/wdk-wallet").DisposalError;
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
export type NordsternNoRouteError = import("./errors.js").NordsternNoRouteError;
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
/**
 * The configuration of the Nordstern swidge protocol.
 */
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
     * - The address that receives the integrator's share of the convenience fee. Required when `convenienceFee` is greater than 0.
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
