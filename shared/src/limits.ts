/** Shared input limits for contract source submitted to defender/tester. */
export const MAX_SOURCE_CHARS = 100_000;

/** Max window length for MAX_OUTFLOW_PER_WINDOW (365 days). */
export const MAX_WINDOW_SECONDS = 365 * 24 * 3600;

/** Largest decimal string accepted as a uint256 wei amount. */
export const MAX_UINT256_DECIMAL = (2n ** 256n - 1n).toString();
