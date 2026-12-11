/** The public Nordstern API. */
export const DEFAULT_BASE_URL: "https://api.nordstern.finance";
/** The value sent in the Referer header, so Nordstern can attribute WDK traffic. */
export const DEFAULT_REFERRER: "https://wdk.tether.io";
/** The default request timeout, in milliseconds. */
export const DEFAULT_TIMEOUT: 20000;
/**
 * @typedef {Object} NordsternTx
 * @property {string} to - The Nordstern Guard Contract (also the ERC-20 spender).
 * @property {string} data - The calldata, to be sent as-is.
 * @property {string} value - The native value in wei, as a decimal string.
 */
/**
 * @typedef {Object} NordsternRoute
 * @property {string} src - The input token.
 * @property {string} dst - The output token.
 * @property {string} fromAmount - The input amount, in base units.
 * @property {string} toAmount - The expected output amount, after any convenience fee.
 * @property {string} [minToAmount] - The minimum output amount the transaction enforces on-chain.
 * @property {string} gasEstimate - The estimated gas units of the transaction.
 * @property {number} [simulationBlock] - The block the route was simulated at.
 * @property {number} [convenienceFee] - The convenience fee in percent, when one was requested.
 * @property {string} [convenienceFeeAmount] - The whole convenience fee in output token base units, already deducted from toAmount.
 * @property {NordsternTx} tx - The transaction to send.
 */
/**
 * @typedef {Object} NordsternRawChain
 * @property {string | number} ChainID - The chain id.
 * @property {string} ChainName - The chain's API name (e.g. 'base').
 * @property {string} [RouterAddress] - The Guard Contract address on that chain.
 */
/**
 * @typedef {Object} NordsternApiClientConfig
 * @property {string} [baseUrl] - The API base URL.
 * @property {string} [referrer] - The Referer header value.
 * @property {string} [apiKey] - A Nordstern API key, sent as a Bearer token.
 * @property {number} [timeout] - The request timeout, in milliseconds.
 * @property {typeof fetch} [fetch] - A fetch implementation (defaults to the global fetch).
 */
/**
 * A minimal client for the Nordstern HTTP API.
 */
export default class NordsternApiClient {
    /**
     * Creates a new API client.
     *
     * @param {NordsternApiClientConfig} [config] - The client configuration.
     */
    constructor(config?: NordsternApiClientConfig);
    /** @private */
    private _baseUrl;
    /** @private */
    private _referrer;
    /** @private */
    private _apiKey;
    /** @private */
    private _timeout;
    /** @private */
    private _fetch;
    /**
     * Requests the best route for a same-chain swap.
     *
     * @param {number} chainId - The chain id.
     * @param {Record<string, string>} params - The query parameters (src, dst, amount, recipient, slippage, ...).
     * @returns {Promise<NordsternRoute>} The route.
     */
    getRoute(chainId: number, params: Record<string, string>): Promise<NordsternRoute>;
    /**
     * Requests USD prices for tokens on a chain.
     *
     * @param {number} chainId - The chain id.
     * @param {string[]} tokens - The token addresses.
     * @returns {Promise<Record<string, number | null>>} The prices, keyed by token address.
     */
    getPrices(chainId: number, tokens: string[]): Promise<Record<string, number | null>>;
    /**
     * Requests the chains Nordstern supports.
     *
     * @returns {Promise<Record<string, NordsternRawChain>>} The chains, keyed by chain id.
     */
    getChains(): Promise<Record<string, NordsternRawChain>>;
    /** @private */
    private _get;
}
export type NordsternTx = {
    /**
     * - The Nordstern Guard Contract (also the ERC-20 spender).
     */
    to: string;
    /**
     * - The calldata, to be sent as-is.
     */
    data: string;
    /**
     * - The native value in wei, as a decimal string.
     */
    value: string;
};
export type NordsternRoute = {
    /**
     * - The input token.
     */
    src: string;
    /**
     * - The output token.
     */
    dst: string;
    /**
     * - The input amount, in base units.
     */
    fromAmount: string;
    /**
     * - The expected output amount, after any convenience fee.
     */
    toAmount: string;
    /**
     * - The minimum output amount the transaction enforces on-chain.
     */
    minToAmount?: string;
    /**
     * - The estimated gas units of the transaction.
     */
    gasEstimate: string;
    /**
     * - The block the route was simulated at.
     */
    simulationBlock?: number;
    /**
     * - The convenience fee in percent, when one was requested.
     */
    convenienceFee?: number;
    /**
     * - The whole convenience fee in output token base units, already deducted from toAmount.
     */
    convenienceFeeAmount?: string;
    /**
     * - The transaction to send.
     */
    tx: NordsternTx;
};
export type NordsternRawChain = {
    /**
     * - The chain id.
     */
    ChainID: string | number;
    /**
     * - The chain's API name (e.g. 'base').
     */
    ChainName: string;
    /**
     * - The Guard Contract address on that chain.
     */
    RouterAddress?: string;
};
export type NordsternApiClientConfig = {
    /**
     * - The API base URL.
     */
    baseUrl?: string;
    /**
     * - The Referer header value.
     */
    referrer?: string;
    /**
     * - A Nordstern API key, sent as a Bearer token.
     */
    apiKey?: string;
    /**
     * - The request timeout, in milliseconds.
     */
    timeout?: number;
    /**
     * - A fetch implementation (defaults to the global fetch).
     */
    fetch?: typeof fetch;
};
