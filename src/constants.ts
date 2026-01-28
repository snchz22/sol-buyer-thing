import { PublicKey } from "@solana/web3.js";

// ---------------------------------------------------------------------------
// Program IDs — these are fixed on-chain addresses
// ---------------------------------------------------------------------------
// Separated from config.ts so modules that only need program IDs (like PDA
// derivations and instruction builders) can import without triggering env
// var validation. This allows offline testing of pure-logic modules.
//
// Updated to match the official pump-public-docs IDL:
// https://github.com/pump-fun/pump-public-docs/blob/main/idl/pump.json
// ---------------------------------------------------------------------------

/**
 * Pump.fun program (the "pump" AMM / bonding curve program).
 * This is the main program that handles token creation and trading.
 */
export const PUMP_PROGRAM_ID = new PublicKey(
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P"
);

/**
 * SPL Token-2022 program. Pump.fun tokens use Token-2022 (not the
 * legacy SPL Token program), which supports extensions like transfer fees.
 */
export const TOKEN_2022_PROGRAM_ID = new PublicKey(
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
);

/**
 * Associated Token Account (ATA) program. Derives deterministic token
 * account addresses for a given wallet + mint combination.
 */
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
);

/**
 * Mayhem Shield program — provides MEV protection for launches.
 * When "mayhem mode" is enabled, transactions route through this
 * program to prevent sandwich attacks.
 */
export const MAYHEM_PROGRAM_ID = new PublicKey(
  "MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e"
);

/**
 * The Pump.fun global state account. Stores protocol-wide configuration
 * such as fee percentages and the current fee recipient address.
 * Derived as PDA with seed "global" from PUMP_PROGRAM_ID.
 */
export const PUMP_GLOBAL = new PublicKey(
  "4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf"
);

/**
 * Pump.fun fee recipient address. When NOT in Mayhem mode, buy
 * instructions send fees to this address.
 */
export const PUMP_FEE_RECIPIENT = new PublicKey(
  "CebN5WGQ4jvEPvsVU4EoHEpgzq1VV7AbCJ5PSbMRkWn6"
);

/**
 * Mayhem fee recipient addresses. When Mayhem Shield is enabled,
 * a random address from this list is selected as the fee recipient.
 * Source: https://github.com/pump-fun/pump-public-docs/blob/main/README.md
 */
export const MAYHEM_FEE_RECIPIENTS: PublicKey[] = [
  new PublicKey("GesfTA3X2arioaHp8bbKdjG9vJtskViWACZoYvxp4twS"),
  new PublicKey("4budycTjhs9fD6xw62VBducVTNgMgJJ5BgtKq7mAZwn6"),
  new PublicKey("8SBKzEQU4nLSzcwF4a74F2iaUDQyTfjGndn6qUWBnrpR"),
  new PublicKey("4UQeTP1T39KZ9Sfxzo3WR5skgsaP6NZa87BAkuazLEKH"),
  new PublicKey("8sNeir4QsLsJdYpc9RZacohhK1Y5FLU3nC5LXgYB4aa6"),
  new PublicKey("Fh9HmeLNUMVCvejxCtCL2DbYaRyBFVJ5xrWkLnMH6fdk"),
  new PublicKey("463MEnMeGyJekNZFQSTUABBEbLnvMTALbT6ZmsxAbAdq"),
  new PublicKey("6AUH3WEHucYZyC61hqpqYUWVto5qA5hjHuNQ32GNnNxA"),
];

/**
 * Pump.fun fee program — handles fee configuration.
 * Referenced in the buy instruction IDL.
 */
export const FEE_PROGRAM_ID = new PublicKey(
  "pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ"
);

/**
 * System program — used for creating accounts and transferring SOL.
 */
export const SYSTEM_PROGRAM_ID = new PublicKey(
  "11111111111111111111111111111111"
);

/**
 * Sysvar Rent — used by some instructions that check rent exemption.
 */
export const RENT_SYSVAR = new PublicKey(
  "SysvarRent111111111111111111111111111111111"
);

// ---------------------------------------------------------------------------
// Protocol constants
// ---------------------------------------------------------------------------

/**
 * Default slippage tolerance for buy transactions (5%).
 * A buy for 1 SOL will set maxSolCost to 1.05 SOL.
 */
export const DEFAULT_SLIPPAGE_BPS = 500; // 5% in basis points

/**
 * Compute unit limit set on each transaction.
 * 100,000 CUs is recommended by Pump.fun FAQ.
 */
export const COMPUTE_UNIT_LIMIT = 250_000;

/**
 * Pinata IPFS gateway base URL for resolving uploaded content.
 */
export const PINATA_GATEWAY = "https://gateway.pinata.cloud/ipfs";
