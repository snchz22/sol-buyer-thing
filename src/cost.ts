import { Connection, PublicKey } from "@solana/web3.js";
import type { BondingCurveState, CreateCostEstimate } from "./types.js";

// ---------------------------------------------------------------------------
// Cost Estimation & Bonding Curve Math
// ---------------------------------------------------------------------------
//
// These utilities help estimate costs before submitting transactions.
// The bonding curve uses a constant-product formula (x * y = k) similar
// to Uniswap V2, where:
//   x = virtualSolReserves (SOL side)
//   y = virtualTokenReserves (token side)
//
// When buying tokens with SOL:
//   tokensOut = (virtualTokenReserves * solIn) / (virtualSolReserves + solIn)
//
// When estimating SOL cost for a given token amount:
//   solCost = (virtualSolReserves * tokenAmount) / (virtualTokenReserves - tokenAmount)
// ---------------------------------------------------------------------------

/**
 * Estimate the cost of creating a new token.
 *
 * The main cost is rent exemption — Solana requires accounts to hold a
 * minimum SOL balance to remain alive. The mint account for Token-2022
 * is approximately 234 bytes (82 base + extensions).
 *
 * @param connection - Solana RPC connection
 * @returns Estimated costs broken down by category
 */
export async function estimateCreateCost(
  connection: Connection
): Promise<CreateCostEstimate> {
  // Token-2022 mint accounts are ~234 bytes (82 base mint + extensions).
  // We estimate on the high side to avoid surprises.
  const mintRentBytes = 234;
  const mintRent = BigInt(
    await connection.getMinimumBalanceForRentExemption(mintRentBytes)
  );

  // Base transaction fee is 5000 lamports (0.000005 SOL) per signature.
  // Create has 2 signatures (user + mint), so 10000 lamports.
  const baseFee = BigInt(10_000);

  // Priority fee: this is a compute budget fee that goes to the validator
  // to incentivize including your transaction sooner.
  // We estimate based on 100,000 CU at the configured micro-lamport rate.
  // Actual fee = (computeUnits * microLamports) / 1_000_000
  const priorityFee = BigInt(0); // Priority fee is paid in the TX itself

  const total = mintRent + baseFee + priorityFee;

  return { mintRent, baseFee, priorityFee, total };
}

/**
 * Parse the bonding curve account data from the on-chain account.
 *
 * Account data layout (82 bytes for old format, 151 bytes for new):
 *   offset 0:  discriminator (8 bytes)
 *   offset 8:  virtualTokenReserves (u64, 8 bytes)
 *   offset 16: virtualSolReserves (u64, 8 bytes)
 *   offset 24: realTokenReserves (u64, 8 bytes)
 *   offset 32: realSolReserves (u64, 8 bytes)
 *   offset 40: tokenTotalSupply (u64, 8 bytes)
 *   offset 48: complete (bool, 1 byte)
 *   offset 49: creator (PublicKey, 32 bytes)
 *   offset 81: is_mayhem_mode (bool, 1 byte)
 *
 * @param data - Raw account data buffer
 * @returns Parsed bonding curve state
 */
export function parseBondingCurveState(data: Buffer): BondingCurveState {
  const offset = 8; // skip Anchor discriminator

  const virtualTokenReserves = data.readBigUInt64LE(offset);
  const virtualSolReserves = data.readBigUInt64LE(offset + 8);
  const realTokenReserves = data.readBigUInt64LE(offset + 16);
  const realSolReserves = data.readBigUInt64LE(offset + 24);
  const tokenTotalSupply = data.readBigUInt64LE(offset + 32);
  const complete = data[offset + 40] === 1;

  // New fields (present in both 82-byte and 151-byte accounts)
  const creator = new PublicKey(data.slice(49, 81));
  const isMayhemMode = data.length > 81 ? data[81] === 1 : false;

  return {
    virtualTokenReserves,
    virtualSolReserves,
    realTokenReserves,
    realSolReserves,
    tokenTotalSupply,
    complete,
    creator,
    isMayhemMode,
  };
}

/**
 * Estimate how many tokens you would receive for a given SOL amount,
 * using the constant-product bonding curve formula.
 *
 * Formula: tokensOut = (virtualTokenReserves * solIn) / (virtualSolReserves + solIn)
 *
 * This is an approximation — the actual amount may differ slightly due to
 * fees and rounding in the on-chain program.
 *
 * @param state - Current bonding curve state
 * @param solLamports - Amount of SOL to spend (in lamports)
 * @returns Estimated number of tokens received (raw, not adjusted for decimals)
 */
export function estimateTokensForSol(
  state: BondingCurveState,
  solLamports: bigint
): bigint {
  // Constant-product formula: x * y = k
  // tokensOut = (y * dx) / (x + dx)
  // where x = virtualSolReserves, y = virtualTokenReserves, dx = solLamports
  const numerator = state.virtualTokenReserves * solLamports;
  const denominator = state.virtualSolReserves + solLamports;
  return numerator / denominator;
}

/**
 * Estimate the SOL cost for a given number of tokens,
 * using the inverse constant-product formula.
 *
 * Formula: solCost = (virtualSolReserves * tokenAmount) / (virtualTokenReserves - tokenAmount)
 *
 * @param state - Current bonding curve state
 * @param tokenAmount - Number of tokens to buy (raw units)
 * @returns Estimated SOL cost in lamports
 */
export function estimateSolForTokens(
  state: BondingCurveState,
  tokenAmount: bigint
): bigint {
  if (tokenAmount >= state.virtualTokenReserves) {
    throw new Error("Token amount exceeds bonding curve reserves");
  }
  const numerator = state.virtualSolReserves * tokenAmount;
  const denominator = state.virtualTokenReserves - tokenAmount;
  // Add 1 to round up (you always pay at least this much)
  return numerator / denominator + BigInt(1);
}
