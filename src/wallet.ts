import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { PRIVATE_KEY } from "./config.js";

/**
 * Load the user's wallet keypair from the PRIVATE_KEY environment variable.
 *
 * The private key must be a base58-encoded string (the format you get when
 * exporting a private key from Phantom or other Solana wallets). This is
 * decoded into a 64-byte Uint8Array that Solana uses as a keypair (the first
 * 32 bytes are the private key, the last 32 bytes are the public key).
 *
 * @returns A Solana Keypair ready for signing transactions.
 * @throws If the key is not valid base58 or not 64 bytes.
 */
export function loadWallet(): Keypair {
  try {
    const decoded = bs58.decode(PRIVATE_KEY);
    return Keypair.fromSecretKey(decoded);
  } catch (err) {
    console.error("Failed to load wallet from PRIVATE_KEY.");
    console.error(
      "Make sure it is a valid base58-encoded Solana private key."
    );
    process.exit(1);
  }
}
