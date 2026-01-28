import {
  Connection,
  Keypair,
  Transaction,
  TransactionInstruction,
  ComputeBudgetProgram,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { COMPUTE_UNIT_LIMIT } from "./constants.js";
import type { TransactionResult } from "./types.js";

// ---------------------------------------------------------------------------
// Transaction Building, Sending & Confirmation
// ---------------------------------------------------------------------------
//
// Solana transactions contain:
//   1. A recent blockhash (for deduplication and expiry — ~60 seconds)
//   2. One or more instructions (the actual operations to perform)
//   3. Signatures from all required signers
//
// We also prepend "Compute Budget" instructions to:
//   - Set a compute unit limit (how much CPU the transaction can use)
//   - Set a priority fee (extra payment to validators for faster inclusion)
// ---------------------------------------------------------------------------

/** Default priority fee in micro-lamports (used if not overridden). */
const DEFAULT_PRIORITY_FEE = 100_000;

/**
 * Build and send a transaction with priority fee and confirmation.
 *
 * This function:
 * 1. Creates a new Transaction with a fresh blockhash
 * 2. Prepends ComputeBudget instructions for priority fee + CU limit
 * 3. Adds the provided instruction(s)
 * 4. Sends with all required signers
 * 5. Waits for "confirmed" commitment (1-2 seconds after landing)
 *
 * @param connection - Solana RPC connection
 * @param instructions - One or more instructions to include
 * @param payer - The wallet paying for the transaction (must sign)
 * @param additionalSigners - Extra signers (e.g., the mint keypair for create)
 * @param priorityFee - Priority fee in micro-lamports (default: 100,000)
 * @returns The transaction signature
 */
export async function buildAndSendTransaction(
  connection: Connection,
  instructions: TransactionInstruction[],
  payer: Keypair,
  additionalSigners: Keypair[] = [],
  priorityFee: number = DEFAULT_PRIORITY_FEE
): Promise<TransactionResult> {
  // Get a recent blockhash — this is required for every transaction and
  // acts as a nonce. Transactions expire after ~60 seconds if not confirmed.
  const { blockhash, lastValidBlockHeight } =
    await connection.getLatestBlockhash("confirmed");

  const tx = new Transaction();
  tx.recentBlockhash = blockhash;
  tx.lastValidBlockHeight = lastValidBlockHeight;
  tx.feePayer = payer.publicKey;

  // --- Compute Budget Instructions ---
  // These are special "system" instructions that configure transaction limits.
  //
  // SetComputeUnitLimit: Caps the CU usage. If the transaction exceeds this,
  // it fails. 100,000 CU is recommended by Pump.fun.
  //
  // SetComputeUnitPrice: Sets the priority fee in micro-lamports per CU.
  // Higher = more likely to be included by validators during congestion.
  // Actual fee = (CU_limit * price) / 1_000_000 lamports.

  tx.add(
    ComputeBudgetProgram.setComputeUnitLimit({
      units: COMPUTE_UNIT_LIMIT,
    })
  );

  if (priorityFee > 0) {
    tx.add(
      ComputeBudgetProgram.setComputeUnitPrice({
        microLamports: priorityFee,
      })
    );
  }

  // Add the actual instruction(s)
  for (const ix of instructions) {
    tx.add(ix);
  }

  // All signers: the payer (wallet) + any additional signers (e.g., mint keypair)
  const signers = [payer, ...additionalSigners];

  // Send and wait for confirmation.
  // "confirmed" means the transaction has been confirmed by 1+ validators
  // (but not yet finalized — finalization takes ~30 seconds).
  const signature = await sendAndConfirmTransaction(connection, tx, signers, {
    commitment: "confirmed",
  });

  return { signature };
}

/**
 * Send a transaction with retry logic.
 *
 * If the transaction fails (network timeout, blockhash expired, etc.),
 * this function will retry up to `maxRetries` times with a fresh blockhash.
 *
 * @param connection - Solana RPC connection
 * @param instructions - Instructions to include in the transaction
 * @param payer - The wallet paying for the transaction
 * @param additionalSigners - Extra signers
 * @param maxRetries - Maximum number of retry attempts (default: 3)
 * @param priorityFee - Priority fee in micro-lamports (default: 100,000)
 * @returns The transaction result
 * @throws After exhausting all retries
 */
export async function sendWithRetry(
  connection: Connection,
  instructions: TransactionInstruction[],
  payer: Keypair,
  additionalSigners: Keypair[] = [],
  maxRetries: number = 3,
  priorityFee: number = DEFAULT_PRIORITY_FEE
): Promise<TransactionResult> {
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await buildAndSendTransaction(
        connection,
        instructions,
        payer,
        additionalSigners,
        priorityFee
      );
    } catch (err) {
      lastError = err as Error;
      if (attempt < maxRetries) {
        // Wait briefly before retrying to let the network settle
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }

  throw new Error(
    `Transaction failed after ${maxRetries} attempts: ${lastError?.message}`
  );
}
