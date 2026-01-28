import { Connection, Keypair } from "@solana/web3.js";
import chalk from "chalk";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import "dotenv/config";

// ---------------------------------------------------------------------------
// Mainnet E2E Test — focused script with delays to avoid rate limiting
// ---------------------------------------------------------------------------

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  console.log(chalk.bold.white("\n  Pump Launcher — Mainnet Test\n"));

  // ── Load config (lazy to avoid import-time exits) ───────────────────
  const { RPC_URL } = await import("./config.js");
  const { loadWallet } = await import("./wallet.js");
  const { uploadTokenMetadata } = await import("./ipfs.js");
  const { buildCreateV2Instruction } = await import("./instructions/createV2.js");
  const { buildBuyInstruction, buildCreateAtaInstruction } = await import("./instructions/buy.js");
  const { sendWithRetry } = await import("./transaction.js");
  const {
    estimateCreateCost,
    parseBondingCurveState,
    estimateTokensForSol,
  } = await import("./cost.js");
  const { deriveBondingCurve } = await import("./pda.js");
  const {
    formatSol,
    formatTokenAmount,
    solToLamports,
    lamportsToSol,
    explorerUrl,
    getClusterFromRpcUrl,
  } = await import("./utils.js");

  const cluster = getClusterFromRpcUrl(RPC_URL);
  console.log(chalk.gray(`  Network: ${cluster}`));
  console.log(chalk.gray(`  RPC:     ${RPC_URL}`));

  // ── Wallet ──────────────────────────────────────────────────────────
  const wallet = loadWallet();
  const connection = new Connection(RPC_URL, "confirmed");

  const balance = await connection.getBalance(wallet.publicKey);
  console.log(chalk.gray(`  Wallet:  ${wallet.publicKey.toBase58()}`));
  console.log(chalk.gray(`  Balance: ${formatSol(balance)}`));

  if (balance < 50_000_000) {
    console.log(chalk.red("  Not enough SOL. Need at least 0.05."));
    process.exit(1);
  }

  // ── IPFS Upload ─────────────────────────────────────────────────────
  console.log();
  console.log(chalk.cyan("  [1/4] Uploading metadata to IPFS..."));

  // Create a minimal 1x1 PNG test image
  const testImagePath = path.join(__dirname, "..", "test-token.png");
  const pngBytes = Buffer.from(
    "89504e470d0a1a0a0000000d49484452000000010000000108020000009001" +
      "2e00000000c4944415478016360f8cf00000001010000187218f500000000" +
      "49454e44ae426082",
    "hex"
  );
  fs.writeFileSync(testImagePath, pngBytes);

  const ipfsResult = await uploadTokenMetadata(
    "Test Pump Token",
    "TPT",
    "Automated test token created by pump-launcher",
    testImagePath
  );
  fs.unlinkSync(testImagePath);

  console.log(chalk.green(`  ✓ Metadata URI: ${ipfsResult.metadataUri}`));

  // ── Wait before RPC calls ───────────────────────────────────────────
  console.log(chalk.gray("  Waiting before RPC calls..."));
  await sleep(3000);

  // ── Create Token ────────────────────────────────────────────────────
  console.log();
  console.log(chalk.cyan("  [2/4] Creating token (create_v2)..."));

  const mintKeypair = Keypair.generate();
  console.log(chalk.gray(`  Mint: ${mintKeypair.publicKey.toBase58()}`));

  const createIx = buildCreateV2Instruction(
    mintKeypair.publicKey,
    wallet.publicKey,
    "Test Pump Token",
    "TPT",
    ipfsResult.metadataUri,
    true // mayhem mode
  );

  let createSig: string;
  try {
    const result = await sendWithRetry(
      connection,
      [createIx],
      wallet,
      [mintKeypair],
      3
    );
    createSig = result.signature;
    console.log(chalk.green(`  ✓ Created! Sig: ${createSig}`));
    console.log(chalk.gray(`  Explorer: ${explorerUrl("tx", createSig, cluster)}`));
  } catch (err) {
    console.log(chalk.red(`  ✗ Create failed: ${(err as Error).message}`));
    process.exit(1);
  }

  // ── Wait for account to propagate ───────────────────────────────────
  console.log(chalk.gray("  Waiting for bonding curve to propagate..."));
  await sleep(5000);

  // ── Read Bonding Curve ──────────────────────────────────────────────
  console.log();
  console.log(chalk.cyan("  [3/4] Reading bonding curve state..."));

  const bondingCurvePda = deriveBondingCurve(mintKeypair.publicKey);
  let curveState;
  try {
    const acctInfo = await connection.getAccountInfo(bondingCurvePda);
    if (!acctInfo) {
      console.log(chalk.red("  ✗ Bonding curve account not found"));
      console.log(chalk.yellow("  Token was created. Skipping buy."));
      console.log(chalk.gray(`  Token: ${explorerUrl("address", mintKeypair.publicKey.toBase58(), cluster)}`));
      process.exit(0);
    }
    curveState = parseBondingCurveState(acctInfo.data as Buffer);
    console.log(chalk.green(`  ✓ Virtual token reserves: ${curveState.virtualTokenReserves}`));
    console.log(chalk.green(`  ✓ Virtual SOL reserves:   ${curveState.virtualSolReserves}`));
  } catch (err) {
    console.log(chalk.red(`  ✗ Failed to read curve: ${(err as Error).message}`));
    process.exit(1);
  }

  // ── Buy ─────────────────────────────────────────────────────────────
  await sleep(2000);

  console.log();
  console.log(chalk.cyan("  [4/4] Buying tokens (0.001 SOL)..."));

  const buySol = 0.001;
  const buyLamports = solToLamports(buySol);
  const estimatedTokens = estimateTokensForSol(curveState, buyLamports);
  const maxSolCost =
    buyLamports + (buyLamports * BigInt(500)) / BigInt(10000); // 5% slippage

  console.log(chalk.gray(`  Amount: ${buySol} SOL`));
  console.log(chalk.gray(`  Est. tokens: ${formatTokenAmount(estimatedTokens)}`));
  console.log(chalk.gray(`  Max cost (5% slippage): ${formatSol(maxSolCost)}`));

  // Create user's ATA first (idempotent — safe if it already exists)
  const createAtaIx = buildCreateAtaInstruction(
    wallet.publicKey,
    wallet.publicKey,
    mintKeypair.publicKey
  );

  const buyIx = buildBuyInstruction(
    mintKeypair.publicKey,
    wallet.publicKey,
    estimatedTokens,
    maxSolCost,
    true, // mayhem mode
    curveState.creator // creator from bonding curve (= our wallet)
  );

  try {
    const buyResult = await sendWithRetry(connection, [createAtaIx, buyIx], wallet, [], 3);
    console.log(chalk.green(`  ✓ Buy confirmed! Sig: ${buyResult.signature}`));
    console.log(chalk.gray(`  Explorer: ${explorerUrl("tx", buyResult.signature, cluster)}`));
  } catch (err) {
    console.log(chalk.red(`  ✗ Buy failed: ${(err as Error).message}`));
    console.log(chalk.yellow("  Token was still created successfully."));
  }

  // ── Summary ─────────────────────────────────────────────────────────
  console.log();
  console.log(chalk.bold.green("  ══ Done ══"));
  console.log(chalk.white(`  Token: ${explorerUrl("address", mintKeypair.publicKey.toBase58(), cluster)}`));
  console.log(chalk.white(`  Create TX: ${explorerUrl("tx", createSig!, cluster)}`));

  const finalBal = await connection.getBalance(wallet.publicKey);
  console.log(chalk.gray(`  Remaining balance: ${formatSol(finalBal)}`));
  console.log();
}

main().catch((err) => {
  console.error(chalk.red(`Fatal: ${err.message}`));
  process.exit(1);
});
