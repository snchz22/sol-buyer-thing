import { NextRequest, NextResponse } from "next/server";
import {
  PublicKey,
  Transaction,
  TransactionInstruction,
  ComputeBudgetProgram,
} from "@solana/web3.js";
import {
  getConnection,
  getWallet,
  getCluster,
  getPriorityFee,
  LAMPORTS_PER_SOL,
  sendTransactionShotgun,
  getCachedBlockhash,
} from "@/lib/pump";

const PUMP_PROGRAM_ID = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const PUMP_GLOBAL = new PublicKey("4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf");
const PUMP_FEE_RECIPIENT = new PublicKey("CebN5WGQ4jvEPvsVU4EoHEpgzq1VV7AbCJ5PSbMRkWn6");
const FEE_PROGRAM_ID = new PublicKey("pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ");
const SYSTEM_PROGRAM_ID = new PublicKey("11111111111111111111111111111111");

const MAYHEM_FEE_RECIPIENTS = [
  "GesfTA3X2arioaHp8bbKdjG9vJtskViWACZoYvxp4twS",
  "4budycTjhs9fD6xw62VBducVTNgMgJJ5BgtKq7mAZwn6",
  "8SBKzEQU4nLSzcwF4a74F2iaUDQyTfjGndn6qUWBnrpR",
  "4UQeTP1T39KZ9Sfxzo3WR5skgsaP6NZa87BAkuazLEKH",
  "8sNeir4QsLsJdYpc9RZacohhK1Y5FLU3nC5LXgYB4aa6",
  "Fh9HmeLNUMVCvejxCtCL2DbYaRyBFVJ5xrWkLnMH6fdk",
  "463MEnMeGyJekNZFQSTUABBEbLnvMTALbT6ZmsxAbAdq",
  "6AUH3WEHucYZyC61hqpqYUWVto5qA5hjHuNQ32GNnNxA",
].map((s) => new PublicKey(s));

const BUY_DISCRIMINATOR = Buffer.from([102, 6, 61, 18, 1, 218, 235, 234]);
const COMPUTE_UNIT_LIMIT = 150_000;
const DEFAULT_SLIPPAGE_BPS = 500;

function derivePda(seeds: (Buffer | Uint8Array)[], programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, programId)[0];
}

function encodeU64(value: bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(value, 0);
  return buf;
}

function deriveBondingCurve(mint: PublicKey): PublicKey {
  return derivePda([Buffer.from("bonding-curve"), mint.toBuffer()], PUMP_PROGRAM_ID);
}
function deriveAssociatedBondingCurve(mint: PublicKey): PublicKey {
  const bc = deriveBondingCurve(mint);
  return derivePda([bc.toBuffer(), TOKEN_2022_PROGRAM_ID.toBuffer(), mint.toBuffer()], ASSOCIATED_TOKEN_PROGRAM_ID);
}
function deriveAssociatedTokenAccount(owner: PublicKey, mint: PublicKey): PublicKey {
  return derivePda([owner.toBuffer(), TOKEN_2022_PROGRAM_ID.toBuffer(), mint.toBuffer()], ASSOCIATED_TOKEN_PROGRAM_ID);
}
function deriveEventAuthority(): PublicKey {
  return derivePda([Buffer.from("__event_authority")], PUMP_PROGRAM_ID);
}
function deriveCreatorVault(creator: PublicKey): PublicKey {
  return derivePda([Buffer.from("creator-vault"), creator.toBuffer()], PUMP_PROGRAM_ID);
}
function deriveGlobalVolumeAccumulator(): PublicKey {
  return derivePda([Buffer.from("volume-accumulator")], PUMP_PROGRAM_ID);
}
function deriveUserVolumeAccumulator(user: PublicKey): PublicKey {
  return derivePda([Buffer.from("volume-accumulator"), user.toBuffer()], PUMP_PROGRAM_ID);
}
function deriveFeeConfig(): PublicKey {
  const seed = Buffer.alloc(32);
  seed.set(FEE_PROGRAM_ID.toBuffer().slice(0, 32));
  return derivePda([Buffer.from("fee_config"), seed], FEE_PROGRAM_ID);
}

function parseBondingCurveState(data: Buffer) {
  const offset = 8;
  return {
    virtualTokenReserves: data.readBigUInt64LE(offset),
    virtualSolReserves: data.readBigUInt64LE(offset + 8),
    realTokenReserves: data.readBigUInt64LE(offset + 16),
    realSolReserves: data.readBigUInt64LE(offset + 24),
    tokenTotalSupply: data.readBigUInt64LE(offset + 32),
    complete: data[offset + 40] === 1,
    creator: new PublicKey(data.slice(49, 81)),
    isMayhemMode: data.length > 81 ? data[81] === 1 : false,
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { mintAddress, solAmount, slippageBps, mayhemMode } = body;

    if (!mintAddress || !solAmount) {
      return NextResponse.json({ error: "Missing: mintAddress, solAmount" }, { status: 400 });
    }

    const connection = getConnection();
    const wallet = getWallet();
    const mint = new PublicKey(mintAddress);
    const slippage = slippageBps ?? DEFAULT_SLIPPAGE_BPS;

    // Fetch bonding curve state
    const bondingCurveAddr = deriveBondingCurve(mint);
    const accountInfo = await connection.getAccountInfo(bondingCurveAddr);
    if (!accountInfo) {
      return NextResponse.json({ error: "Bonding curve not found" }, { status: 404 });
    }

    const state = parseBondingCurveState(Buffer.from(accountInfo.data));
    const solLamports = BigInt(Math.round(solAmount * LAMPORTS_PER_SOL));

    // Estimate tokens using constant-product formula
    const tokensOut =
      (state.virtualTokenReserves * solLamports) /
      (state.virtualSolReserves + solLamports);

    // Slippage protection
    const maxSolCost = solLamports + (solLamports * BigInt(slippage)) / BigInt(10000);

    // Build ATA creation instruction (idempotent)
    const ata = deriveAssociatedTokenAccount(wallet.publicKey, mint);
    const createAtaIx = new TransactionInstruction({
      keys: [
        { pubkey: wallet.publicKey, isSigner: true, isWritable: true },
        { pubkey: ata, isSigner: false, isWritable: true },
        { pubkey: wallet.publicKey, isSigner: false, isWritable: false },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
      programId: ASSOCIATED_TOKEN_PROGRAM_ID,
      data: Buffer.from([1]),
    });

    // Build buy instruction
    const feeRecipient = mayhemMode
      ? MAYHEM_FEE_RECIPIENTS[Math.floor(Math.random() * MAYHEM_FEE_RECIPIENTS.length)]
      : PUMP_FEE_RECIPIENT;

    const buyData = Buffer.concat([
      BUY_DISCRIMINATOR,
      encodeU64(tokensOut),
      encodeU64(maxSolCost),
      Buffer.from([0]), // track_volume = None
    ]);

    const buyIx = new TransactionInstruction({
      keys: [
        { pubkey: PUMP_GLOBAL, isSigner: false, isWritable: false },
        { pubkey: feeRecipient, isSigner: false, isWritable: true },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: deriveBondingCurve(mint), isSigner: false, isWritable: true },
        { pubkey: deriveAssociatedBondingCurve(mint), isSigner: false, isWritable: true },
        { pubkey: ata, isSigner: false, isWritable: true },
        { pubkey: wallet.publicKey, isSigner: true, isWritable: true },
        { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: deriveCreatorVault(state.creator), isSigner: false, isWritable: true },
        { pubkey: deriveEventAuthority(), isSigner: false, isWritable: false },
        { pubkey: PUMP_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: deriveGlobalVolumeAccumulator(), isSigner: false, isWritable: false },
        { pubkey: deriveUserVolumeAccumulator(wallet.publicKey), isSigner: false, isWritable: true },
        { pubkey: deriveFeeConfig(), isSigner: false, isWritable: false },
        { pubkey: FEE_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
      programId: PUMP_PROGRAM_ID,
      data: buyData,
    });

    // Send with retry
    const maxRetries = 3;
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const { blockhash, lastValidBlockHeight } = await getCachedBlockhash();

        const tx = new Transaction();
        tx.recentBlockhash = blockhash;
        tx.lastValidBlockHeight = lastValidBlockHeight;
        tx.feePayer = wallet.publicKey;

        tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNIT_LIMIT }));
        const priorityFee = getPriorityFee();
        if (priorityFee > 0) {
          tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: priorityFee }));
        }
        tx.add(createAtaIx);
        tx.add(buyIx);

        const signature = await sendTransactionShotgun(tx, [wallet]);

        await connection.confirmTransaction(
          { signature, blockhash, lastValidBlockHeight },
          "confirmed"
        );

        const cluster = getCluster();
        return NextResponse.json({
          signature,
          tokensReceived: tokensOut.toString(),
          solSpent: solAmount,
          explorerUrl: `https://explorer.solana.com/tx/${signature}?cluster=${cluster}`,
        });
      } catch (err) {
        lastError = err as Error;
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    }

    return NextResponse.json(
      { error: `Buy failed after ${maxRetries} attempts: ${lastError?.message}` },
      { status: 500 }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
