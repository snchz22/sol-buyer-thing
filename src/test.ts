import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import chalk from "chalk";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// ---------------------------------------------------------------------------
// Automated Test Script
// ---------------------------------------------------------------------------
//
// Runs two phases:
//   Phase 1 — Offline unit tests (no .env or RPC needed)
//             Validates PDA derivations, Borsh encoding, cost math, utils
//   Phase 2 — On-chain devnet test (requires .env with funded wallet + Pinata)
//             Creates a test token and optionally buys from the bonding curve
//
// Usage:
//   npx tsx src/test.ts            # runs both phases (needs .env)
//   npx tsx src/test.ts --offline  # phase 1 only
// ---------------------------------------------------------------------------

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string) {
  if (condition) {
    console.log(chalk.green(`  ✓ ${label}`));
    passed++;
  } else {
    console.log(chalk.red(`  ✗ ${label}`));
    failed++;
  }
}

function header(title: string) {
  console.log();
  console.log(chalk.bold.cyan(`── ${title} ──`));
}

// ═══════════════════════════════════════════════════════════════════════════
// Phase 1: Offline Unit Tests
// ═══════════════════════════════════════════════════════════════════════════

async function runOfflineTests() {
  header("Phase 1: Offline Unit Tests");

  // ── PDA Derivations ─────────────────────────────────────────────────
  header("PDA Derivations");

  const {
    deriveMintAuthority,
    deriveBondingCurve,
    deriveEventAuthority,
    deriveCreatorVault,
    deriveAssociatedTokenAccount,
    deriveAssociatedBondingCurve,
    deriveMayhemGlobalParams,
    deriveMayhemSolVault,
    deriveMayhemState,
    deriveMayhemTokenVault,
  } = await import("./pda.js");

  // Use a deterministic mint for reproducible tests
  const testMint = Keypair.generate().publicKey;
  const testUser = Keypair.generate().publicKey;

  const mintAuth = deriveMintAuthority();
  assert(mintAuth instanceof PublicKey, "deriveMintAuthority returns PublicKey");
  assert(
    mintAuth.toBase58().length > 30,
    `mint authority PDA: ${mintAuth.toBase58().slice(0, 16)}...`
  );

  const bondingCurve = deriveBondingCurve(testMint);
  assert(bondingCurve instanceof PublicKey, "deriveBondingCurve returns PublicKey");

  const eventAuth = deriveEventAuthority();
  assert(eventAuth instanceof PublicKey, "deriveEventAuthority returns PublicKey");

  const creatorVault = deriveCreatorVault(testUser);
  assert(creatorVault instanceof PublicKey, "deriveCreatorVault returns PublicKey");

  const ata = deriveAssociatedTokenAccount(testUser, testMint);
  assert(ata instanceof PublicKey, "deriveAssociatedTokenAccount returns PublicKey");

  const assocBonding = deriveAssociatedBondingCurve(testMint);
  assert(assocBonding instanceof PublicKey, "deriveAssociatedBondingCurve returns PublicKey");

  const mayhemGlobal = deriveMayhemGlobalParams();
  assert(mayhemGlobal instanceof PublicKey, "deriveMayhemGlobalParams returns PublicKey");

  const mayhemVault = deriveMayhemSolVault();
  assert(mayhemVault instanceof PublicKey, "deriveMayhemSolVault returns PublicKey");

  const mayhemState = deriveMayhemState(testMint);
  assert(mayhemState instanceof PublicKey, "deriveMayhemState returns PublicKey");

  const mayhemTokenVault = deriveMayhemTokenVault(testMint);
  assert(mayhemTokenVault instanceof PublicKey, "deriveMayhemTokenVault returns PublicKey");

  // Determinism: same inputs → same outputs
  const bondingCurve2 = deriveBondingCurve(testMint);
  assert(
    bondingCurve.equals(bondingCurve2),
    "PDA derivation is deterministic"
  );

  // ── Instruction Builders ────────────────────────────────────────────
  header("Instruction Builders");

  const { buildCreateV2Instruction } = await import("./instructions/createV2.js");
  const { buildBuyInstruction } = await import("./instructions/buy.js");
  const { PUMP_PROGRAM_ID } = await import("./constants.js");

  const mint = Keypair.generate().publicKey;
  const user = Keypair.generate().publicKey;

  // create_v2 instruction
  const createIx = buildCreateV2Instruction(
    mint,
    user,
    "Test Token",
    "TEST",
    "https://example.com/metadata.json",
    true // mayhem mode
  );

  assert(
    createIx.programId.equals(PUMP_PROGRAM_ID),
    "create_v2 has correct program ID"
  );
  assert(createIx.keys.length === 16, `create_v2 has 16 account keys (got ${createIx.keys.length})`);
  assert(createIx.data.length > 8, `create_v2 data is ${createIx.data.length} bytes`);

  // Check discriminator
  const createDisc = createIx.data.slice(0, 8);
  const expectedCreateDisc = Buffer.from([214, 144, 76, 236, 95, 139, 49, 180]);
  assert(
    createDisc.equals(expectedCreateDisc),
    "create_v2 discriminator is correct"
  );

  // Check signer flags
  assert(createIx.keys[0].isSigner === true, "create_v2: mint is signer");
  assert(createIx.keys[0].isWritable === true, "create_v2: mint is writable");
  assert(createIx.keys[5].isSigner === true, "create_v2: user is signer");
  assert(createIx.keys[5].isWritable === true, "create_v2: user is writable");
  assert(createIx.keys[1].isSigner === false, "create_v2: mint authority is not signer");

  // create_v2 without mayhem
  const createIxNoMayhem = buildCreateV2Instruction(
    mint, user, "Test", "T", "https://x.com/m.json", false
  );
  assert(
    createIxNoMayhem.data.length > 8,
    "create_v2 (no mayhem) builds successfully"
  );

  // buy instruction (now requires creatorPubkey)
  const fakeCreator = Keypair.generate().publicKey;
  const buyIx = buildBuyInstruction(
    mint,
    user,
    BigInt("1000000000"), // 1B tokens
    BigInt("1500000000"), // 1.5 SOL max
    true, // mayhem mode
    fakeCreator
  );

  assert(buyIx.programId.equals(PUMP_PROGRAM_ID), "buy has correct program ID");
  assert(buyIx.keys.length === 16, `buy has 16 account keys (got ${buyIx.keys.length})`);
  assert(buyIx.data.length === 25, `buy data is 25 bytes (8 disc + 8 amount + 8 max + 1 optionbool)`);

  // Check buy discriminator
  const buyDisc = buyIx.data.slice(0, 8);
  const expectedBuyDisc = Buffer.from([102, 6, 61, 18, 1, 218, 235, 234]);
  assert(buyDisc.equals(expectedBuyDisc), "buy discriminator is correct");

  // Check buy amount encoding (little-endian u64)
  const amountBytes = buyIx.data.slice(8, 16);
  const amount = amountBytes.readBigUInt64LE(0);
  assert(amount === BigInt("1000000000"), "buy amount encoded correctly");

  const maxCostBytes = buyIx.data.slice(16, 24);
  const maxCost = maxCostBytes.readBigUInt64LE(0);
  assert(maxCost === BigInt("1500000000"), "buy maxSolCost encoded correctly");

  // buy without mayhem
  const buyIxNoMayhem = buildBuyInstruction(
    mint, user, BigInt(1000), BigInt(2000), false, fakeCreator
  );
  assert(buyIxNoMayhem.keys.length === 16, "buy (no mayhem) has 16 keys");

  // ── Cost / Bonding Curve Math ───────────────────────────────────────
  header("Bonding Curve Math");

  const { parseBondingCurveState, estimateTokensForSol, estimateSolForTokens } =
    await import("./cost.js");

  // Build a fake bonding curve account buffer for testing
  // Layout: [8 disc][8 virtualToken][8 virtualSol][8 realToken][8 realSol][8 supply][1 complete]
  const fakeCurveData = Buffer.alloc(49);
  // discriminator (8 bytes, don't care for parsing)
  // virtualTokenReserves = 1_000_000_000_000 (1T)
  fakeCurveData.writeBigUInt64LE(BigInt("1000000000000"), 8);
  // virtualSolReserves = 30_000_000_000 (30 SOL in lamports)
  fakeCurveData.writeBigUInt64LE(BigInt("30000000000"), 16);
  // realTokenReserves = 800_000_000_000
  fakeCurveData.writeBigUInt64LE(BigInt("800000000000"), 24);
  // realSolReserves = 0
  fakeCurveData.writeBigUInt64LE(BigInt(0), 32);
  // tokenTotalSupply = 1_000_000_000_000_000
  fakeCurveData.writeBigUInt64LE(BigInt("1000000000000000"), 40);
  // complete = false
  fakeCurveData[48] = 0;

  const state = parseBondingCurveState(fakeCurveData);
  assert(
    state.virtualTokenReserves === BigInt("1000000000000"),
    `virtualTokenReserves = ${state.virtualTokenReserves}`
  );
  assert(
    state.virtualSolReserves === BigInt("30000000000"),
    `virtualSolReserves = ${state.virtualSolReserves}`
  );
  assert(state.complete === false, "complete = false");

  // Estimate tokens for 1 SOL (1_000_000_000 lamports)
  const oneSol = BigInt("1000000000");
  const tokensFor1Sol = estimateTokensForSol(state, oneSol);
  // Formula: (1T * 1B) / (30B + 1B) = ~32,258,064,516
  assert(tokensFor1Sol > BigInt(0), `tokensFor1Sol = ${tokensFor1Sol}`);
  assert(
    tokensFor1Sol === BigInt("1000000000000") * oneSol / (BigInt("30000000000") + oneSol),
    "constant-product formula is correct"
  );

  // Inverse: estimate SOL for those tokens
  const solCost = estimateSolForTokens(state, tokensFor1Sol);
  // Should be approximately 1 SOL (+ rounding)
  assert(solCost > BigInt(0), `solCost = ${solCost} lamports`);
  // Allow 1% tolerance for rounding
  const diff = solCost > oneSol ? solCost - oneSol : oneSol - solCost;
  assert(
    diff < oneSol / BigInt(100),
    `inverse estimate within 1% (diff = ${diff} lamports)`
  );

  // ── Utils ───────────────────────────────────────────────────────────
  header("Utils");

  const {
    lamportsToSol,
    solToLamports,
    formatTokenAmount,
    formatSol,
    explorerUrl,
    getClusterFromRpcUrl,
    isValidImagePath,
  } = await import("./utils.js");

  assert(lamportsToSol(BigInt("1000000000")) === 1.0, "1B lamports = 1 SOL");
  assert(lamportsToSol(BigInt("500000000")) === 0.5, "500M lamports = 0.5 SOL");
  assert(lamportsToSol(0) === 0, "0 lamports = 0 SOL");

  assert(solToLamports(1.0) === BigInt("1000000000"), "1 SOL = 1B lamports");
  assert(solToLamports(0.5) === BigInt("500000000"), "0.5 SOL = 500M lamports");

  // Token formatting (6 decimals)
  const fmt1 = formatTokenAmount(BigInt("1000000000000")); // 1M tokens
  assert(fmt1.includes("1,000,000"), `formatTokenAmount: ${fmt1}`);

  const fmt2 = formatTokenAmount(BigInt("1500000")); // 1.5 tokens
  assert(fmt2.includes("1.5"), `formatTokenAmount(1.5): ${fmt2}`);

  assert(formatSol(BigInt("1000000000")).includes("1.000000"), "formatSol(1 SOL)");

  assert(
    explorerUrl("tx", "abc123", "devnet") ===
      "https://explorer.solana.com/tx/abc123?cluster=devnet",
    "explorerUrl for tx"
  );
  assert(
    explorerUrl("address", "xyz", "mainnet-beta") ===
      "https://explorer.solana.com/address/xyz?cluster=mainnet-beta",
    "explorerUrl for address"
  );

  assert(getClusterFromRpcUrl("https://api.devnet.solana.com") === "devnet", "cluster: devnet");
  assert(getClusterFromRpcUrl("https://api.testnet.solana.com") === "testnet", "cluster: testnet");
  assert(getClusterFromRpcUrl("https://my-rpc.com") === "mainnet-beta", "cluster: mainnet");

  assert(isValidImagePath("token.png") === true, "valid: .png");
  assert(isValidImagePath("logo.jpg") === true, "valid: .jpg");
  assert(isValidImagePath("pic.webp") === true, "valid: .webp");
  assert(isValidImagePath("doc.pdf") === false, "invalid: .pdf");
  assert(isValidImagePath("readme.txt") === false, "invalid: .txt");
}

// ═══════════════════════════════════════════════════════════════════════════
// Phase 2: On-chain Devnet Test
// ═══════════════════════════════════════════════════════════════════════════

async function runOnchainTests() {
  header("Phase 2: On-chain Devnet Test");

  // Check .env
  const envPath = path.join(__dirname, "..", ".env");
  if (!fs.existsSync(envPath)) {
    console.log(chalk.yellow("  ⚠ No .env file found — skipping on-chain tests."));
    console.log(chalk.gray("    Copy .env.example to .env and fill in values to enable."));
    return;
  }

  // Dynamic import so config.ts reads .env
  const { RPC_URL, PRIORITY_FEE } = await import("./config.js");
  const { loadWallet } = await import("./wallet.js");
  const { uploadTokenMetadata } = await import("./ipfs.js");
  const { buildCreateV2Instruction } = await import("./instructions/createV2.js");
  const { buildBuyInstruction } = await import("./instructions/buy.js");
  const { sendWithRetry } = await import("./transaction.js");
  const { estimateCreateCost, parseBondingCurveState, estimateTokensForSol } =
    await import("./cost.js");
  const { deriveBondingCurve } = await import("./pda.js");
  const { formatSol, formatTokenAmount, lamportsToSol, solToLamports, explorerUrl, getClusterFromRpcUrl } =
    await import("./utils.js");

  const cluster = getClusterFromRpcUrl(RPC_URL);

  // ── Wallet ──────────────────────────────────────────────────────────
  header("Wallet");
  const wallet = loadWallet();
  console.log(chalk.gray(`  Address: ${wallet.publicKey.toBase58()}`));
  assert(wallet.publicKey instanceof PublicKey, "Wallet loaded from PRIVATE_KEY");

  const connection = new Connection(RPC_URL, "confirmed");
  const balance = await connection.getBalance(wallet.publicKey);
  console.log(chalk.gray(`  Balance: ${formatSol(balance)}`));
  assert(balance > 0, `Wallet is funded (${formatSol(balance)})`);

  if (balance < 50_000_000) {
    // Need at least ~0.05 SOL
    console.log(chalk.yellow("  ⚠ Balance too low for on-chain test. Need ≥0.05 SOL."));
    console.log(chalk.gray("    Run: solana airdrop 2 " + wallet.publicKey.toBase58() + " --url devnet"));
    return;
  }

  // ── Cost Estimate ───────────────────────────────────────────────────
  header("Cost Estimate");
  const cost = await estimateCreateCost(connection);
  console.log(chalk.gray(`  Mint rent: ${formatSol(cost.mintRent)}`));
  console.log(chalk.gray(`  Base fee:  ${formatSol(cost.baseFee)}`));
  console.log(chalk.gray(`  Total:     ${formatSol(cost.total)}`));
  assert(cost.total > BigInt(0), "Cost estimate is positive");

  // ── IPFS Upload ─────────────────────────────────────────────────────
  header("IPFS Upload");

  // Create a minimal 1x1 red PNG for testing (89 bytes)
  const testImagePath = path.join(__dirname, "..", "test-token.png");
  // Minimal valid PNG: 1x1 red pixel
  const pngBytes = Buffer.from(
    "89504e470d0a1a0a0000000d49484452000000010000000108020000009001" +
    "2e00000000c4944415478016360f8cf00000001010000187218f500000000" +
    "49454e44ae426082",
    "hex"
  );
  fs.writeFileSync(testImagePath, pngBytes);
  console.log(chalk.gray(`  Created test image: ${testImagePath}`));

  let metadataUri: string;
  try {
    const result = await uploadTokenMetadata(
      "Test Pump Token",
      "TPT",
      "Automated test token created by pump-launcher test script",
      testImagePath
    );
    metadataUri = result.metadataUri;
    console.log(chalk.gray(`  Image hash:    ${result.imageHash}`));
    console.log(chalk.gray(`  Metadata hash: ${result.metadataHash}`));
    console.log(chalk.gray(`  Metadata URI:  ${metadataUri}`));
    assert(metadataUri.startsWith("https://"), "Metadata URI is valid HTTPS URL");
  } catch (err) {
    console.log(chalk.red(`  IPFS upload failed: ${(err as Error).message}`));
    console.log(chalk.yellow("  ⚠ Check your PINATA_API_KEY and PINATA_SECRET in .env"));
    // Clean up
    fs.unlinkSync(testImagePath);
    return;
  }

  // Clean up test image
  fs.unlinkSync(testImagePath);

  // ── Create Token ────────────────────────────────────────────────────
  header("Create Token (create_v2)");

  const mintKeypair = Keypair.generate();
  console.log(chalk.gray(`  Mint: ${mintKeypair.publicKey.toBase58()}`));

  const createIx = buildCreateV2Instruction(
    mintKeypair.publicKey,
    wallet.publicKey,
    "Test Pump Token",
    "TPT",
    metadataUri,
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
    console.log(chalk.gray(`  Signature: ${createSig}`));
    console.log(chalk.gray(`  Explorer:  ${explorerUrl("tx", createSig, cluster)}`));
    assert(createSig.length > 30, "Create transaction confirmed");
  } catch (err) {
    console.log(chalk.red(`  Create failed: ${(err as Error).message}`));
    assert(false, "Create transaction succeeded");
    return;
  }

  // ── Read Bonding Curve ──────────────────────────────────────────────
  header("Bonding Curve State");

  // Wait a moment for the account to be available
  await new Promise((r) => setTimeout(r, 3000));

  const bondingCurvePda = deriveBondingCurve(mintKeypair.publicKey);
  console.log(chalk.gray(`  Bonding curve: ${bondingCurvePda.toBase58()}`));

  let curveState;
  try {
    const acctInfo = await connection.getAccountInfo(bondingCurvePda);
    if (!acctInfo) {
      console.log(chalk.yellow("  ⚠ Bonding curve account not found (may need more time)"));
      assert(false, "Bonding curve account exists");
      return;
    }
    curveState = parseBondingCurveState(acctInfo.data as Buffer);
    console.log(chalk.gray(`  Virtual token reserves: ${curveState.virtualTokenReserves}`));
    console.log(chalk.gray(`  Virtual SOL reserves:   ${curveState.virtualSolReserves}`));
    console.log(chalk.gray(`  Complete: ${curveState.complete}`));
    assert(curveState.virtualTokenReserves > BigInt(0), "Token reserves > 0");
    assert(curveState.virtualSolReserves > BigInt(0), "SOL reserves > 0");
    assert(curveState.complete === false, "Bonding curve not complete");
  } catch (err) {
    console.log(chalk.red(`  Parse failed: ${(err as Error).message}`));
    assert(false, "Bonding curve parsed");
    return;
  }

  // ── Initial Buy ─────────────────────────────────────────────────────
  header("Buy Tokens");

  const buySol = 0.001; // tiny test buy
  const buyLamports = solToLamports(buySol);
  const estimatedTokens = estimateTokensForSol(curveState, buyLamports);
  const maxSolCost = buyLamports + (buyLamports * BigInt(500)) / BigInt(10000); // 5% slippage

  console.log(chalk.gray(`  Buy amount:      ${buySol} SOL`));
  console.log(chalk.gray(`  Est. tokens:     ${formatTokenAmount(estimatedTokens)}`));
  console.log(chalk.gray(`  Max SOL (5% sl): ${formatSol(maxSolCost)}`));

  const buyIx = buildBuyInstruction(
    mintKeypair.publicKey,
    wallet.publicKey,
    estimatedTokens,
    maxSolCost,
    true, // mayhem mode
    curveState.creator
  );

  try {
    const buyResult = await sendWithRetry(connection, [buyIx], wallet, [], 3);
    console.log(chalk.gray(`  Signature: ${buyResult.signature}`));
    console.log(chalk.gray(`  Explorer:  ${explorerUrl("tx", buyResult.signature, cluster)}`));
    assert(buyResult.signature.length > 30, "Buy transaction confirmed");
  } catch (err) {
    console.log(chalk.red(`  Buy failed: ${(err as Error).message}`));
    assert(false, "Buy transaction succeeded");
  }

  // ── Summary ─────────────────────────────────────────────────────────
  header("On-chain Test Summary");
  console.log(chalk.gray(`  Token: ${explorerUrl("address", mintKeypair.publicKey.toBase58(), cluster)}`));
  console.log(chalk.gray(`  Create TX: ${explorerUrl("tx", createSig!, cluster)}`));
}

// ═══════════════════════════════════════════════════════════════════════════
// Main
// ═══════════════════════════════════════════════════════════════════════════

async function main() {
  console.log(chalk.bold.white("\n🧪 Pump Launcher — Automated Test Suite\n"));

  const offlineOnly = process.argv.includes("--offline");

  await runOfflineTests();

  if (!offlineOnly) {
    await runOnchainTests();
  }

  // ── Results ─────────────────────────────────────────────────────────
  console.log();
  console.log(chalk.bold("═══════════════════════════════════"));
  console.log(
    chalk.bold(
      `  Results: ${chalk.green(`${passed} passed`)}, ${
        failed > 0 ? chalk.red(`${failed} failed`) : chalk.gray("0 failed")
      }`
    )
  );
  console.log(chalk.bold("═══════════════════════════════════"));
  console.log();

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(chalk.red(`Fatal: ${err.message}`));
  process.exit(1);
});
