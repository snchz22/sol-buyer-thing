import { PublicKey } from "@solana/web3.js";

/**
 * Token metadata collected from the user via interactive prompts.
 */
export interface TokenDetails {
  name: string;
  symbol: string;
  description: string;
  imagePath: string;
  /** Whether to use Mayhem Shield protection (MEV protection). */
  mayhemMode: boolean;
}

/**
 * Result of uploading token image + metadata to IPFS via Pinata.
 */
export interface IpfsUploadResult {
  /** Full gateway URL pointing to the metadata JSON on IPFS. */
  metadataUri: string;
  /** IPFS hash of the uploaded image. */
  imageHash: string;
  /** IPFS hash of the uploaded metadata JSON. */
  metadataHash: string;
}

/**
 * On-chain bonding curve state, parsed from the account data.
 * The bonding curve tracks the virtual reserves used for pricing.
 */
export interface BondingCurveState {
  /** Virtual token reserves in the bonding curve (raw u64). */
  virtualTokenReserves: bigint;
  /** Virtual SOL reserves in the bonding curve (raw u64, in lamports). */
  virtualSolReserves: bigint;
  /** Real token reserves available for purchase (raw u64). */
  realTokenReserves: bigint;
  /** Real SOL reserves deposited (raw u64, in lamports). */
  realSolReserves: bigint;
  /** Total supply of the token (raw u64). */
  tokenTotalSupply: bigint;
  /** Whether the bonding curve has completed (migrated to Raydium). */
  complete: boolean;
  /** The creator's public key (32 bytes). */
  creator: PublicKey;
  /** Whether Mayhem Shield is enabled for this token. */
  isMayhemMode: boolean;
}

/**
 * Cost estimate for creating a token.
 */
export interface CreateCostEstimate {
  /** Rent exemption for the mint account (lamports). */
  mintRent: bigint;
  /** Base transaction fee (lamports). */
  baseFee: bigint;
  /** Priority fee if configured (lamports). */
  priorityFee: bigint;
  /** Total estimated cost (lamports). */
  total: bigint;
}

/**
 * Result of a successfully submitted transaction.
 */
export interface TransactionResult {
  /** The transaction signature (base58 string). */
  signature: string;
  /** The mint public key of the created token (only for create txs). */
  mint?: PublicKey;
}
