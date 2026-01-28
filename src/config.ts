import "dotenv/config";

// Re-export all program IDs and protocol constants from constants.ts
// so existing imports from config.ts continue to work.
export * from "./constants.js";

// ---------------------------------------------------------------------------
// Environment variable loading & validation
// ---------------------------------------------------------------------------

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing required environment variable: ${name}`);
    console.error(`Copy .env.example to .env and fill in the values.`);
    process.exit(1);
  }
  return value;
}

/** Base58-encoded private key for the wallet that will sign transactions. */
export const PRIVATE_KEY = requireEnv("PRIVATE_KEY");

/** Solana JSON-RPC endpoint URL. */
export const RPC_URL = requireEnv("RPC_URL");

/** Pinata API key for uploading images/metadata to IPFS. */
export const PINATA_API_KEY = requireEnv("PINATA_API_KEY");

/** Pinata API secret for uploading images/metadata to IPFS. */
export const PINATA_SECRET = requireEnv("PINATA_SECRET");

/**
 * Priority fee in micro-lamports. Higher values get your transaction
 * included faster when the network is congested.
 * Default: 100_000 micro-lamports.
 */
export const PRIORITY_FEE = parseInt(process.env.PRIORITY_FEE || "100000", 10);
