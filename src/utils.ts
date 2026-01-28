import chalk from "chalk";
import { PublicKey, LAMPORTS_PER_SOL } from "@solana/web3.js";

// ---------------------------------------------------------------------------
// Formatting & Display Helpers
// ---------------------------------------------------------------------------

/**
 * Convert lamports (Solana's smallest unit) to SOL.
 * 1 SOL = 1,000,000,000 lamports (1 billion).
 *
 * @param lamports - Amount in lamports
 * @returns Amount in SOL as a number
 */
export function lamportsToSol(lamports: bigint | number): number {
  return Number(lamports) / LAMPORTS_PER_SOL;
}

/**
 * Convert SOL to lamports.
 *
 * @param sol - Amount in SOL
 * @returns Amount in lamports as a bigint
 */
export function solToLamports(sol: number): bigint {
  return BigInt(Math.round(sol * LAMPORTS_PER_SOL));
}

/**
 * Format a token amount for display, dividing by 10^decimals.
 * Pump.fun tokens use 6 decimals by default.
 *
 * @param rawAmount - Raw token amount (before decimal adjustment)
 * @param decimals - Number of decimals (default: 6)
 * @returns Formatted string like "1,234,567.89"
 */
export function formatTokenAmount(
  rawAmount: bigint,
  decimals: number = 6
): string {
  const divisor = BigInt(10 ** decimals);
  const whole = rawAmount / divisor;
  const frac = rawAmount % divisor;
  const fracStr = frac.toString().padStart(decimals, "0").replace(/0+$/, "");
  const wholeStr = whole.toLocaleString("en-US");
  return fracStr ? `${wholeStr}.${fracStr}` : wholeStr;
}

/**
 * Format SOL amount for display (up to 6 decimal places).
 */
export function formatSol(lamports: bigint | number): string {
  return `${lamportsToSol(lamports).toFixed(6)} SOL`;
}

/**
 * Build a Solana Explorer URL for a transaction or account.
 *
 * @param type - "tx" for transactions, "address" for accounts/tokens
 * @param value - Transaction signature or account address
 * @param cluster - Network cluster (default: "devnet")
 * @returns Full Explorer URL
 */
export function explorerUrl(
  type: "tx" | "address",
  value: string,
  cluster: string = "devnet"
): string {
  const base = "https://explorer.solana.com";
  return `${base}/${type}/${value}?cluster=${cluster}`;
}

/**
 * Display a labeled value in the terminal with color.
 */
export function displayField(label: string, value: string): void {
  console.log(`  ${chalk.gray(label + ":")} ${chalk.white(value)}`);
}

/**
 * Display a section header.
 */
export function displayHeader(title: string): void {
  console.log();
  console.log(chalk.bold.cyan(`═══ ${title} ═══`));
}

/**
 * Display a success message.
 */
export function displaySuccess(message: string): void {
  console.log(chalk.green(`✓ ${message}`));
}

/**
 * Display an error message.
 */
export function displayError(message: string): void {
  console.log(chalk.red(`✗ ${message}`));
}

/**
 * Display a warning message.
 */
export function displayWarning(message: string): void {
  console.log(chalk.yellow(`⚠ ${message}`));
}

/**
 * Validate that a string looks like a valid file path for an image.
 * Checks for common image extensions.
 */
export function isValidImagePath(filePath: string): boolean {
  const ext = filePath.toLowerCase().split(".").pop();
  return ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext || "");
}

/**
 * Determine the cluster name from an RPC URL for explorer links.
 */
export function getClusterFromRpcUrl(rpcUrl: string): string {
  if (rpcUrl.includes("devnet")) return "devnet";
  if (rpcUrl.includes("testnet")) return "testnet";
  return "mainnet-beta";
}
