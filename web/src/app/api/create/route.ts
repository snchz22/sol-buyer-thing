import { NextRequest, NextResponse } from "next/server";
import {
  Keypair,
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
  sendTransactionShotgun,
  getCachedBlockhash,
} from "@/lib/pump";

// Import constants directly (no env validation needed)
const PUMP_PROGRAM_ID = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const MAYHEM_PROGRAM_ID = new PublicKey("MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e");
const PUMP_GLOBAL = new PublicKey("4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf");
const SYSTEM_PROGRAM_ID = new PublicKey("11111111111111111111111111111111");

const CREATE_V2_DISCRIMINATOR = Buffer.from([214, 144, 76, 236, 95, 139, 49, 180]);
const COMPUTE_UNIT_LIMIT = 150_000;

function encodeBorshString(value: string): Buffer {
  const strBytes = Buffer.from(value, "utf-8");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32LE(strBytes.length, 0);
  return Buffer.concat([lenBuf, strBytes]);
}

function derivePda(seeds: (Buffer | Uint8Array)[], programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, programId)[0];
}

function deriveMintAuthority(): PublicKey {
  return derivePda([Buffer.from("mint-authority")], PUMP_PROGRAM_ID);
}
function deriveBondingCurve(mint: PublicKey): PublicKey {
  return derivePda([Buffer.from("bonding-curve"), mint.toBuffer()], PUMP_PROGRAM_ID);
}
function deriveAssociatedBondingCurve(mint: PublicKey): PublicKey {
  const bondingCurve = deriveBondingCurve(mint);
  return derivePda(
    [bondingCurve.toBuffer(), TOKEN_2022_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
}
function deriveEventAuthority(): PublicKey {
  return derivePda([Buffer.from("__event_authority")], PUMP_PROGRAM_ID);
}
function deriveMayhemGlobalParams(): PublicKey {
  return derivePda([Buffer.from("global-params")], MAYHEM_PROGRAM_ID);
}
function deriveMayhemSolVault(): PublicKey {
  return derivePda([Buffer.from("sol-vault")], MAYHEM_PROGRAM_ID);
}
function deriveMayhemState(mint: PublicKey): PublicKey {
  return derivePda([Buffer.from("mayhem-state"), mint.toBuffer()], MAYHEM_PROGRAM_ID);
}
function deriveMayhemTokenVault(mint: PublicKey): PublicKey {
  const solVault = deriveMayhemSolVault();
  return derivePda(
    [solVault.toBuffer(), TOKEN_2022_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
}

function buildCreateV2Instruction(
  mint: PublicKey,
  user: PublicKey,
  name: string,
  symbol: string,
  metadataUri: string,
  mayhemMode: boolean
): TransactionInstruction {
  const data = Buffer.concat([
    CREATE_V2_DISCRIMINATOR,
    encodeBorshString(name),
    encodeBorshString(symbol),
    encodeBorshString(metadataUri),
    user.toBuffer(),
    Buffer.from([mayhemMode ? 1 : 0]),
  ]);

  const keys = [
    { pubkey: mint, isSigner: true, isWritable: true },
    { pubkey: deriveMintAuthority(), isSigner: false, isWritable: false },
    { pubkey: deriveBondingCurve(mint), isSigner: false, isWritable: true },
    { pubkey: deriveAssociatedBondingCurve(mint), isSigner: false, isWritable: true },
    { pubkey: PUMP_GLOBAL, isSigner: false, isWritable: false },
    { pubkey: user, isSigner: true, isWritable: true },
    { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: ASSOCIATED_TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: MAYHEM_PROGRAM_ID, isSigner: false, isWritable: true },
    { pubkey: deriveMayhemGlobalParams(), isSigner: false, isWritable: false },
    { pubkey: deriveMayhemSolVault(), isSigner: false, isWritable: true },
    { pubkey: deriveMayhemState(mint), isSigner: false, isWritable: true },
    { pubkey: deriveMayhemTokenVault(mint), isSigner: false, isWritable: true },
    { pubkey: deriveEventAuthority(), isSigner: false, isWritable: false },
    { pubkey: PUMP_PROGRAM_ID, isSigner: false, isWritable: false },
  ];

  return new TransactionInstruction({ keys, programId: PUMP_PROGRAM_ID, data });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { name, symbol, metadataUri, mayhemMode } = body;

    if (!name || !symbol || !metadataUri) {
      return NextResponse.json(
        { error: "Missing required fields: name, symbol, metadataUri" },
        { status: 400 }
      );
    }

    const connection = getConnection();
    const wallet = getWallet();
    const mintKeypair = Keypair.generate();

    const ix = buildCreateV2Instruction(
      mintKeypair.publicKey,
      wallet.publicKey,
      name,
      symbol,
      metadataUri,
      mayhemMode ?? false
    );

    // Build and send transaction with retry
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
        tx.add(ix);

        const signature = await sendTransactionShotgun(tx, [wallet, mintKeypair]);

        await connection.confirmTransaction(
          { signature, blockhash, lastValidBlockHeight },
          "confirmed"
        );

        const cluster = getCluster();
        return NextResponse.json({
          signature,
          mintAddress: mintKeypair.publicKey.toBase58(),
          explorerUrl: `https://explorer.solana.com/tx/${signature}?cluster=${cluster}`,
          mintExplorerUrl: `https://explorer.solana.com/address/${mintKeypair.publicKey.toBase58()}?cluster=${cluster}`,
          cluster,
        });
      } catch (err) {
        lastError = err as Error;
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    }

    return NextResponse.json(
      { error: `Transaction failed after ${maxRetries} attempts: ${lastError?.message}` },
      { status: 500 }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
