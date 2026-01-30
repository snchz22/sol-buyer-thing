/**
 * Server-side bridge to the pump-launcher core modules.
 * All functions here run on the server only (API routes).
 */
import "dotenv/config";
import path from "path";
import { fileURLToPath } from "url";
import { Connection, Keypair, LAMPORTS_PER_SOL, Transaction } from "@solana/web3.js";
import bs58 from "bs58";

// Load .env from the parent pump-launcher root
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(__dirname, "../../../.env");

// Ensure dotenv reads from the parent project
import dotenv from "dotenv";
dotenv.config({ path: envPath });

// --- Re-usable connection & wallet ---

let _connection: Connection | null = null;
let _wallet: Keypair | null = null;

export function getConnection(): Connection {
  if (!_connection) {
    const rpcUrl = process.env.RPC_URL;
    if (!rpcUrl) throw new Error("RPC_URL not set in .env");
    _connection = new Connection(rpcUrl, "confirmed");
  }
  return _connection;
}

export function getWallet(): Keypair {
  if (!_wallet) {
    const pk = process.env.PRIVATE_KEY;
    if (!pk) throw new Error("PRIVATE_KEY not set in .env");
    _wallet = Keypair.fromSecretKey(bs58.decode(pk));
  }
  return _wallet;
}

export function getCluster(): string {
  const rpc = process.env.RPC_URL || "";
  if (rpc.includes("devnet")) return "devnet";
  if (rpc.includes("testnet")) return "testnet";
  return "mainnet-beta";
}

export function getPriorityFee(): number {
  return parseInt(process.env.PRIORITY_FEE || "100000", 10);
}

// --- Multi-RPC connections ---

let _connections: Connection[] | null = null;

export function getConnections(): Connection[] {
  if (!_connections) {
    const rpcUrls = process.env.RPC_URLS;
    if (rpcUrls) {
      _connections = rpcUrls
        .split(",")
        .map((u) => u.trim())
        .filter(Boolean)
        .map((url) => new Connection(url, "confirmed"));
    }
    // Always include the primary connection
    const primary = getConnection();
    if (!_connections || _connections.length === 0) {
      _connections = [primary];
    } else if (!_connections.some((c) => c.rpcEndpoint === primary.rpcEndpoint)) {
      _connections.unshift(primary);
    }
  }
  return _connections;
}

// --- Shotgun multi-RPC send ---

export async function sendTransactionShotgun(
  tx: Transaction,
  signers: Keypair[]
): Promise<string> {
  // Sign once, send to all RPCs
  tx.sign(...signers);
  const rawTx = tx.serialize();

  const connections = getConnections();

  if (connections.length === 1) {
    return connections[0].sendRawTransaction(rawTx, {
      skipPreflight: true,
      maxRetries: 0,
    });
  }

  const results = await Promise.allSettled(
    connections.map((conn) =>
      conn.sendRawTransaction(rawTx, {
        skipPreflight: true,
        maxRetries: 0,
      })
    )
  );

  // Return first successful signature
  for (const result of results) {
    if (result.status === "fulfilled") {
      return result.value;
    }
  }

  // All failed — throw the first error
  const firstRejection = results.find((r) => r.status === "rejected") as
    | PromiseRejectedResult
    | undefined;
  throw firstRejection?.reason ?? new Error("All RPC sends failed");
}

// --- Cached blockhash ---

let _cachedBlockhash: {
  blockhash: string;
  lastValidBlockHeight: number;
  fetchedAt: number;
} | null = null;

const BLOCKHASH_CACHE_MS = 2000;

export async function getCachedBlockhash(): Promise<{
  blockhash: string;
  lastValidBlockHeight: number;
}> {
  const now = Date.now();
  if (_cachedBlockhash && now - _cachedBlockhash.fetchedAt < BLOCKHASH_CACHE_MS) {
    return {
      blockhash: _cachedBlockhash.blockhash,
      lastValidBlockHeight: _cachedBlockhash.lastValidBlockHeight,
    };
  }

  const connection = getConnection();
  const { blockhash, lastValidBlockHeight } =
    await connection.getLatestBlockhash("confirmed");

  _cachedBlockhash = { blockhash, lastValidBlockHeight, fetchedAt: now };
  return { blockhash, lastValidBlockHeight };
}

export { LAMPORTS_PER_SOL };
