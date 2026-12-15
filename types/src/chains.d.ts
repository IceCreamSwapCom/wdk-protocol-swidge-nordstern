/**
 * Converts a chain returned by the Nordstern API into a swidge supported chain.
 *
 * @param {NordsternRawChain} raw - The chain, as returned by the API.
 * @returns {SwidgeSupportedChain} The chain with its display name, `'evm'` type and native token symbol.
 */
export function toSupportedChain(raw: NordsternRawChain): SwidgeSupportedChain;
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeSupportedChain} SwidgeSupportedChain */
/** @typedef {import('./api-client.js').NordsternRawChain} NordsternRawChain */
/**
 * Placeholder used when a chain returned by the Nordstern API is not in {@link KNOWN_CHAINS} yet.
 */
export const UNKNOWN_NATIVE_TOKEN: "NATIVE";
/**
 * Display names and native token symbols of the chains Nordstern served when this version was released.
 * The live list comes from the Nordstern API; this table only adds what the API does not return.
 *
 * @type {Record<number, { name: string, nativeToken: string }>}
 */
export const KNOWN_CHAINS: Record<number, {
    name: string;
    nativeToken: string;
}>;
export type SwidgeSupportedChain = import("@tetherto/wdk-wallet/protocols").SwidgeSupportedChain;
export type NordsternRawChain = import("./api-client.js").NordsternRawChain;
