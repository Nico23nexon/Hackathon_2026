const WEI_PER_AVAX = 10n ** 18n;
const FUJI_TX_EXPLORER = "https://testnet.snowtrace.io/tx/";

/** AVAX amount for a projector. Whole numbers stay whole; otherwise two decimals. */
export function formatAvax(wei: string): string {
  const value = BigInt(wei);
  const whole = value / WEI_PER_AVAX;
  const fraction = (value % WEI_PER_AVAX).toString().padStart(18, "0").slice(0, 2);
  if (fraction === "00") {
    return whole.toString();
  }
  return `${whole.toString()}.${fraction}`;
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

/** Avalanche Fuji (chain id 43113) transaction link. */
export function explorerTxUrl(txHash: string): string {
  return `${FUJI_TX_EXPLORER}${txHash}`;
}
