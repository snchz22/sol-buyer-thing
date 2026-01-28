import { PublicKey } from "@solana/web3.js";
import {
  PUMP_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  MAYHEM_PROGRAM_ID,
  FEE_PROGRAM_ID,
} from "./constants.js";

// ---------------------------------------------------------------------------
// PDA (Program Derived Address) Derivations
// ---------------------------------------------------------------------------
//
// PDAs are deterministic addresses derived from a program ID and a set of
// "seeds". They don't have a corresponding private key, so only the program
// that owns them can sign for them.
//
// Updated to match the official pump-public-docs IDL:
// https://github.com/pump-fun/pump-public-docs/blob/main/idl/pump.json
// ---------------------------------------------------------------------------

// ---- Pump Program PDAs ----

/**
 * Derives the mint authority PDA for the Pump program.
 * Seeds: ["mint-authority"]
 */
export function deriveMintAuthority(): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("mint-authority")],
    PUMP_PROGRAM_ID
  );
  return pda;
}

/**
 * Derives the bonding curve PDA for a specific mint.
 * Seeds: ["bonding-curve", mint_pubkey]
 */
export function deriveBondingCurve(mint: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("bonding-curve"), mint.toBuffer()],
    PUMP_PROGRAM_ID
  );
  return pda;
}

/**
 * Derives the event authority PDA for the Pump program.
 * Seeds: ["__event_authority"]
 */
export function deriveEventAuthority(): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("__event_authority")],
    PUMP_PROGRAM_ID
  );
  return pda;
}

/**
 * Derives the creator vault PDA for a specific user (creator).
 * Seeds: ["creator-vault", creator_pubkey]
 */
export function deriveCreatorVault(creator: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("creator-vault"), creator.toBuffer()],
    PUMP_PROGRAM_ID
  );
  return pda;
}

/**
 * Derives the global volume accumulator PDA.
 * Seeds: ["global_volume_accumulator"]
 */
export function deriveGlobalVolumeAccumulator(): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global_volume_accumulator")],
    PUMP_PROGRAM_ID
  );
  return pda;
}

/**
 * Derives the user volume accumulator PDA.
 * Seeds: ["user_volume_accumulator", user_pubkey]
 */
export function deriveUserVolumeAccumulator(user: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("user_volume_accumulator"), user.toBuffer()],
    PUMP_PROGRAM_ID
  );
  return pda;
}

// ---- Fee Program PDAs ----

/**
 * The second seed for the fee_config PDA — a fixed 32-byte constant
 * from the IDL.
 */
const FEE_CONFIG_SEED2 = Buffer.from([
  1, 86, 224, 246, 147, 102, 90, 207, 68, 219, 21, 104, 191, 23, 91, 170, 81,
  137, 203, 151, 245, 210, 255, 59, 101, 93, 43, 182, 253, 109, 24, 176,
]);

/**
 * Derives the fee config PDA from the fee program.
 * Seeds: ["fee_config", <32-byte constant>]
 */
export function deriveFeeConfig(): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("fee_config"), FEE_CONFIG_SEED2],
    FEE_PROGRAM_ID
  );
  return pda;
}

// ---- Mayhem Program PDAs ----

/**
 * Derives the global params PDA for the Mayhem Shield program.
 * Seeds: ["global-params"]
 */
export function deriveMayhemGlobalParams(): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global-params")],
    MAYHEM_PROGRAM_ID
  );
  return pda;
}

/**
 * Derives the SOL vault PDA for the Mayhem Shield program.
 * Seeds: ["sol-vault"]
 */
export function deriveMayhemSolVault(): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("sol-vault")],
    MAYHEM_PROGRAM_ID
  );
  return pda;
}

/**
 * Derives the mayhem state PDA for a specific mint.
 * Seeds: ["mayhem-state", mint_pubkey]
 */
export function deriveMayhemState(mint: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("mayhem-state"), mint.toBuffer()],
    MAYHEM_PROGRAM_ID
  );
  return pda;
}

// ---- Token-2022 Associated Token Accounts ----

/**
 * Derives a Token-2022 Associated Token Account (ATA) address.
 * Seeds: [owner, TOKEN_2022_PROGRAM_ID, mint]
 * Program: Associated Token Program
 */
export function deriveAssociatedTokenAccount(
  owner: PublicKey,
  mint: PublicKey
): PublicKey {
  const [ata] = PublicKey.findProgramAddressSync(
    [owner.toBuffer(), TOKEN_2022_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  return ata;
}

/**
 * Derives the bonding curve's ATA for a given mint.
 */
export function deriveAssociatedBondingCurve(mint: PublicKey): PublicKey {
  const bondingCurve = deriveBondingCurve(mint);
  return deriveAssociatedTokenAccount(bondingCurve, mint);
}

/**
 * Derives the Mayhem token vault's ATA for a given mint.
 */
export function deriveMayhemTokenVault(mint: PublicKey): PublicKey {
  const solVault = deriveMayhemSolVault();
  return deriveAssociatedTokenAccount(solVault, mint);
}
