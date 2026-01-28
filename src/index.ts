import { Connection, Keypair } from "@solana/web3.js";
import ora from "ora";
import chalk from "chalk";
import { RPC_URL, DEFAULT_SLIPPAGE_BPS } from "./config.js";
import { loadWallet } from "./wallet.js";
import { uploadTokenMetadata } from "./ipfs.js";
import { buildCreateV2Instruction } from "./instructions/createV2.js";
import { buildBuyInstruction, buildCreateAtaInstruction } from "./instructions/buy.js";
import { sendWithRetry } from "./transaction.js";
import {
  estimateCreateCost,
  parseBondingCurveState,
  estimateTokensForSol,
} from "./cost.js";
import { deriveBondingCurve } from "./pda.js";
import {
  promptTokenDetails,
  promptConfirmCreate,
  promptInitialBuy,
  promptConfirmBuy,
  promptRetry,
} from "./prompts.js";
import {
  formatSol,
  formatTokenAmount,
  lamportsToSol,
  solToLamports,
  explorerUrl,
  getClusterFromRpcUrl,
  displayHeader,
  displayField,
  displaySuccess,
  displayError,
  displayWarning,
} from "./utils.js";

// ---------------------------------------------------------------------------
// Pump Launcher — Interactive CLI
// ---------------------------------------------------------------------------
//
// This is the main entry point. It orchestrates the full token launch flow:
//
// 1. Load wallet and show balance
// 2. Collect token details via interactive prompts
// 3. Upload image + metadata to IPFS via Pinata
// 4. Estimate costs and confirm with user
// 5. Build and send the create_v2 transaction
// 6. Optionally: perform an initial buy on the new token
// 7. Display results with Solana Explorer links
// ---------------------------------------------------------------------------

async function main() {
  const cluster = getClusterFromRpcUrl(RPC_URL);

  // ── Step 1: Load wallet & show balance ──────────────────────────────
  displayHeader("Pump Launcher");
  console.log(chalk.gray(`  Network: ${cluster}`));

  const wallet = loadWallet();
  const connection = new Connection(RPC_URL, "confirmed");

  const balance = await connection.getBalance(wallet.publicKey);
  displayField("Wallet", wallet.publicKey.toBase58());
  displayField("Balance", formatSol(balance));

  if (balance === 0) {
    displayError("Wallet has zero balance. Fund it before proceeding.");
    process.exit(1);
  }

  // ── Step 2: Collect token details ───────────────────────────────────
  displayHeader("Token Details");
  const tokenDetails = await promptTokenDetails();

  // ── Step 3: Upload to IPFS ──────────────────────────────────────────
  displayHeader("IPFS Upload");
  const spinner = ora("Uploading image to IPFS...").start();

  let metadataUri: string;
  try {
    spinner.text = "Uploading image to IPFS...";
    const result = await uploadTokenMetadata(
      tokenDetails.name,
      tokenDetails.symbol,
      tokenDetails.description,
      tokenDetails.imagePath
    );
    metadataUri = result.metadataUri;
    spinner.succeed("Metadata uploaded to IPFS");
    displayField("Image hash", result.imageHash);
    displayField("Metadata hash", result.metadataHash);
    displayField("Metadata URI", metadataUri);
  } catch (err) {
    spinner.fail("IPFS upload failed");
    displayError((err as Error).message);
    process.exit(1);
  }

  // ── Step 4: Estimate cost & confirm ─────────────────────────────────
  displayHeader("Cost Estimate");
  const costEstimate = await estimateCreateCost(connection);
  displayField("Mint rent", formatSol(costEstimate.mintRent));
  displayField("Base fee", formatSol(costEstimate.baseFee));
  displayField("Total estimate", formatSol(costEstimate.total));

  const confirmed = await promptConfirmCreate(
    lamportsToSol(costEstimate.total).toFixed(6)
  );
  if (!confirmed) {
    displayWarning("Cancelled by user.");
    process.exit(0);
  }

  // ── Step 5: Generate mint keypair & send create_v2 ──────────────────
  displayHeader("Creating Token");

  // Generate a brand-new keypair for the token mint.
  // This keypair is used ONCE as a signer in the create_v2 transaction.
  // After creation, the mint authority is transferred to the Pump program PDA.
  const mintKeypair = Keypair.generate();
  displayField("Mint address", mintKeypair.publicKey.toBase58());

  const createIx = buildCreateV2Instruction(
    mintKeypair.publicKey,
    wallet.publicKey,
    tokenDetails.name,
    tokenDetails.symbol,
    metadataUri,
    tokenDetails.mayhemMode
  );

  let createSignature: string | null = null;
  let createAttempts = 0;
  const maxCreateAttempts = 3;

  while (createAttempts < maxCreateAttempts) {
    createAttempts++;
    const createSpinner = ora(
      `Sending create transaction (attempt ${createAttempts}/${maxCreateAttempts})...`
    ).start();

    try {
      const result = await sendWithRetry(
        connection,
        [createIx],
        wallet,
        [mintKeypair],
        1 // single attempt per loop iteration (we handle retries ourselves)
      );
      createSignature = result.signature;
      createSpinner.succeed("Token created successfully!");
      break;
    } catch (err) {
      createSpinner.fail("Create transaction failed");
      if (createAttempts < maxCreateAttempts) {
        const retry = await promptRetry((err as Error).message);
        if (!retry) {
          displayWarning("Cancelled by user.");
          process.exit(0);
        }
      } else {
        displayError(
          `Failed after ${maxCreateAttempts} attempts: ${(err as Error).message}`
        );
        process.exit(1);
      }
    }
  }

  // Show create results
  displayHeader("Token Created");
  displayField("Mint", mintKeypair.publicKey.toBase58());
  displayField("Signature", createSignature!);
  displayField(
    "Explorer (token)",
    explorerUrl("address", mintKeypair.publicKey.toBase58(), cluster)
  );
  displayField("Explorer (tx)", explorerUrl("tx", createSignature!, cluster));

  // ── Step 6: Optional initial buy ────────────────────────────────────
  const buyAmountSol = await promptInitialBuy();

  if (buyAmountSol !== null && buyAmountSol > 0) {
    displayHeader("Initial Buy");

    // Fetch the bonding curve state to estimate tokens received
    const bondingCurvePda = deriveBondingCurve(mintKeypair.publicKey);
    const fetchSpinner = ora("Fetching bonding curve state...").start();

    let bondingCurveData: Buffer;
    try {
      const accountInfo = await connection.getAccountInfo(bondingCurvePda);
      if (!accountInfo) {
        fetchSpinner.fail("Bonding curve account not found");
        displayError(
          "The bonding curve account hasn't been created yet. " +
            "This can happen if the create transaction hasn't fully propagated."
        );
        process.exit(1);
      }
      bondingCurveData = accountInfo.data as Buffer;
      fetchSpinner.succeed("Bonding curve state fetched");
    } catch (err) {
      fetchSpinner.fail("Failed to fetch bonding curve");
      displayError((err as Error).message);
      process.exit(1);
    }

    const curveState = parseBondingCurveState(bondingCurveData);
    const buyLamports = solToLamports(buyAmountSol);

    // Estimate tokens using constant-product formula
    const estimatedTokens = estimateTokensForSol(curveState, buyLamports);

    // Apply slippage: maxSolCost = buyLamports * (1 + slippageBps/10000)
    const maxSolCost =
      buyLamports + (buyLamports * BigInt(DEFAULT_SLIPPAGE_BPS)) / BigInt(10000);

    const buyConfirmed = await promptConfirmBuy(
      buyAmountSol.toFixed(4),
      formatTokenAmount(estimatedTokens),
      lamportsToSol(maxSolCost).toFixed(6)
    );

    if (!buyConfirmed) {
      displayWarning("Buy cancelled. Token was still created successfully.");
      process.exit(0);
    }

    // Create user's ATA first (idempotent — safe if it already exists)
    const createAtaIx = buildCreateAtaInstruction(
      wallet.publicKey,
      wallet.publicKey,
      mintKeypair.publicKey
    );

    // Build buy instruction
    const buyIx = buildBuyInstruction(
      mintKeypair.publicKey,
      wallet.publicKey,
      estimatedTokens,
      maxSolCost,
      tokenDetails.mayhemMode,
      curveState.creator
    );

    let buyAttempts = 0;
    const maxBuyAttempts = 3;

    while (buyAttempts < maxBuyAttempts) {
      buyAttempts++;
      const buySpinner = ora(
        `Sending buy transaction (attempt ${buyAttempts}/${maxBuyAttempts})...`
      ).start();

      try {
        const buyResult = await sendWithRetry(
          connection,
          [createAtaIx, buyIx],
          wallet,
          [],
          1
        );
        buySpinner.succeed("Buy transaction confirmed!");
        displayField("Buy signature", buyResult.signature);
        displayField(
          "Explorer (buy tx)",
          explorerUrl("tx", buyResult.signature, cluster)
        );
        break;
      } catch (err) {
        buySpinner.fail("Buy transaction failed");
        if (buyAttempts < maxBuyAttempts) {
          const retry = await promptRetry((err as Error).message);
          if (!retry) {
            displayWarning(
              "Buy cancelled. Token was still created successfully."
            );
            break;
          }
        } else {
          displayError(
            `Buy failed after ${maxBuyAttempts} attempts: ${(err as Error).message}`
          );
          displayWarning("Token was still created successfully.");
        }
      }
    }
  }

  // ── Final Summary ───────────────────────────────────────────────────
  displayHeader("Done");
  displaySuccess(
    `Token "${tokenDetails.name}" ($${tokenDetails.symbol}) launched!`
  );
  displayField("Mint", mintKeypair.publicKey.toBase58());
  displayField(
    "View on Explorer",
    explorerUrl("address", mintKeypair.publicKey.toBase58(), cluster)
  );
  console.log();
}

// Run the CLI
main().catch((err) => {
  displayError(`Unexpected error: ${err.message}`);
  process.exit(1);
});
