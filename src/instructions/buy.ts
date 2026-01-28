import {
  PublicKey,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  PUMP_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  PUMP_GLOBAL,
  PUMP_FEE_RECIPIENT,
  MAYHEM_FEE_RECIPIENTS,
  FEE_PROGRAM_ID,
} from "../constants.js";
import {
  deriveBondingCurve,
  deriveAssociatedBondingCurve,
  deriveAssociatedTokenAccount,
  deriveEventAuthority,
  deriveCreatorVault,
  deriveGlobalVolumeAccumulator,
  deriveUserVolumeAccumulator,
  deriveFeeConfig,
} from "../pda.js";

// ---------------------------------------------------------------------------
// buy Instruction Builder
// ---------------------------------------------------------------------------
// Updated to match the official IDL from:
// https://github.com/pump-fun/pump-public-docs/blob/main/idl/pump.json
//
// 16 accounts, 3 args (amount, max_sol_cost, track_volume)
// ---------------------------------------------------------------------------

/**
 * The 8-byte instruction discriminator for `buy`.
 * SHA256("global:buy")[0..8]
 */
const BUY_DISCRIMINATOR = Buffer.from([
  102, 6, 61, 18, 1, 218, 235, 234,
]);

/**
 * Encode a u64 as an 8-byte little-endian Buffer.
 */
function encodeU64(value: bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(value, 0);
  return buf;
}

/**
 * Pick a random Mayhem fee recipient from the predefined list.
 */
function randomMayhemFeeRecipient(): PublicKey {
  const idx = Math.floor(Math.random() * MAYHEM_FEE_RECIPIENTS.length);
  return MAYHEM_FEE_RECIPIENTS[idx];
}

/**
 * Encode the OptionBool type used by track_volume.
 * In Borsh, Option<bool> is:
 *   - 0x00 = None
 *   - 0x01 0x00 = Some(false)
 *   - 0x01 0x01 = Some(true)
 *
 * The IDL defines this as "OptionBool" which maps to a Rust Option<bool>.
 * We default to None (don't track volume).
 */
function encodeOptionBool(value: boolean | null): Buffer {
  if (value === null) {
    return Buffer.from([0]); // None
  }
  return Buffer.from([1, value ? 1 : 0]); // Some(bool)
}

/**
 * Build the `buy` TransactionInstruction.
 *
 * @param mint - The token mint to buy
 * @param user - The buyer's wallet (pays SOL, receives tokens)
 * @param amount - Number of tokens to buy (in raw units)
 * @param maxSolCost - Maximum SOL to spend in lamports (slippage protection)
 * @param mayhemMode - Whether to use Mayhem Shield fee recipient
 * @param creatorPubkey - The token creator's pubkey (for creator_vault derivation)
 * @returns A TransactionInstruction ready to add to a Transaction
 */
export function buildBuyInstruction(
  mint: PublicKey,
  user: PublicKey,
  amount: bigint,
  maxSolCost: bigint,
  mayhemMode: boolean,
  creatorPubkey: PublicKey
): TransactionInstruction {
  // --- Serialize instruction data ---
  // Layout: [8 disc][8 amount][8 maxSolCost][1-2 track_volume(OptionBool)]
  const data = Buffer.concat([
    BUY_DISCRIMINATOR,
    encodeU64(amount),
    encodeU64(maxSolCost),
    encodeOptionBool(null), // track_volume = None
  ]);

  // --- Derive accounts ---
  const bondingCurve = deriveBondingCurve(mint);
  const associatedBondingCurve = deriveAssociatedBondingCurve(mint);
  const associatedUser = deriveAssociatedTokenAccount(user, mint);
  const eventAuthority = deriveEventAuthority();
  const creatorVault = deriveCreatorVault(creatorPubkey);
  const globalVolumeAccumulator = deriveGlobalVolumeAccumulator();
  const userVolumeAccumulator = deriveUserVolumeAccumulator(user);
  const feeConfig = deriveFeeConfig();

  const feeRecipient = mayhemMode
    ? randomMayhemFeeRecipient()
    : PUMP_FEE_RECIPIENT;

  // --- Build account metas (16 accounts, IDL order) ---
  const keys = [
    { pubkey: PUMP_GLOBAL, isSigner: false, isWritable: false },                 // 0: global
    { pubkey: feeRecipient, isSigner: false, isWritable: true },                 // 1: fee_recipient
    { pubkey: mint, isSigner: false, isWritable: false },                        // 2: mint
    { pubkey: bondingCurve, isSigner: false, isWritable: true },                 // 3: bonding_curve
    { pubkey: associatedBondingCurve, isSigner: false, isWritable: true },       // 4: associated_bonding_curve
    { pubkey: associatedUser, isSigner: false, isWritable: true },               // 5: associated_user
    { pubkey: user, isSigner: true, isWritable: true },                          // 6: user
    { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },           // 7: system_program
    { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },       // 8: token_program
    { pubkey: creatorVault, isSigner: false, isWritable: true },                 // 9: creator_vault
    { pubkey: eventAuthority, isSigner: false, isWritable: false },              // 10: event_authority
    { pubkey: PUMP_PROGRAM_ID, isSigner: false, isWritable: false },             // 11: program
    { pubkey: globalVolumeAccumulator, isSigner: false, isWritable: false },     // 12: global_volume_accumulator
    { pubkey: userVolumeAccumulator, isSigner: false, isWritable: true },        // 13: user_volume_accumulator
    { pubkey: feeConfig, isSigner: false, isWritable: false },                   // 14: fee_config
    { pubkey: FEE_PROGRAM_ID, isSigner: false, isWritable: false },              // 15: fee_program
  ];

  return new TransactionInstruction({
    keys,
    programId: PUMP_PROGRAM_ID,
    data,
  });
}

/**
 * Build an instruction to create the user's Associated Token Account (ATA)
 * for a Token-2022 mint, idempotently (no-op if it already exists).
 *
 * This MUST be included before the buy instruction if the user doesn't
 * already have an ATA for the token. The Pump buy instruction expects
 * the ATA to already exist.
 *
 * @param payer - The wallet paying for account creation
 * @param owner - The wallet that will own the ATA
 * @param mint - The token mint
 * @returns A TransactionInstruction for createAssociatedTokenAccountIdempotent
 */
export function buildCreateAtaInstruction(
  payer: PublicKey,
  owner: PublicKey,
  mint: PublicKey
): TransactionInstruction {
  const ata = deriveAssociatedTokenAccount(owner, mint);

  // The ATA program's "create idempotent" instruction uses the same
  // accounts as create but with instruction data byte = 1.
  const keys = [
    { pubkey: payer, isSigner: true, isWritable: true },
    { pubkey: ata, isSigner: false, isWritable: true },
    { pubkey: owner, isSigner: false, isWritable: false },
    { pubkey: mint, isSigner: false, isWritable: false },
    { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
  ];

  return new TransactionInstruction({
    keys,
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    data: Buffer.from([1]), // 1 = CreateIdempotent
  });
}
