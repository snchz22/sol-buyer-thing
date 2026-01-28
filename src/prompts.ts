import { input, confirm, number } from "@inquirer/prompts";
import fs from "fs";
import path from "path";
import type { TokenDetails } from "./types.js";

// ---------------------------------------------------------------------------
// Interactive CLI Prompts
// ---------------------------------------------------------------------------
//
// All user-facing prompts are defined here using @inquirer/prompts.
// Each function collects and validates a specific piece of input.
// ---------------------------------------------------------------------------

/**
 * Prompt the user for all token details: name, symbol, description,
 * image path, and whether to enable Mayhem Shield.
 */
export async function promptTokenDetails(): Promise<TokenDetails> {
  const name = await input({
    message: "Token name:",
    validate: (val) => {
      if (!val.trim()) return "Name is required";
      if (val.length > 32) return "Name must be 32 characters or less";
      return true;
    },
  });

  const symbol = await input({
    message: "Token symbol (ticker):",
    validate: (val) => {
      if (!val.trim()) return "Symbol is required";
      if (val.length > 10) return "Symbol must be 10 characters or less";
      return true;
    },
  });

  const description = await input({
    message: "Token description:",
    validate: (val) => {
      if (!val.trim()) return "Description is required";
      return true;
    },
  });

  const imagePath = await input({
    message: "Path to token image (png/jpg/gif/webp):",
    validate: (val) => {
      if (!val.trim()) return "Image path is required";
      const resolved = path.resolve(val);
      if (!fs.existsSync(resolved)) return `File not found: ${resolved}`;
      const ext = val.toLowerCase().split(".").pop();
      if (!["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext || "")) {
        return "Unsupported image format. Use png, jpg, gif, webp, or svg.";
      }
      return true;
    },
  });

  const mayhemMode = await confirm({
    message: "Enable Mayhem Shield (MEV protection)?",
    default: true,
  });

  return { name, symbol, description, imagePath, mayhemMode };
}

/**
 * Prompt the user to confirm the estimated creation cost.
 */
export async function promptConfirmCreate(
  estimatedCostSol: string
): Promise<boolean> {
  return confirm({
    message: `Estimated creation cost: ~${estimatedCostSol} SOL. Proceed?`,
    default: true,
  });
}

/**
 * Prompt the user for an optional initial buy amount in SOL.
 * Returns null if the user doesn't want to do an initial buy.
 */
export async function promptInitialBuy(): Promise<number | null> {
  const wantsBuy = await confirm({
    message: "Do you want to make an initial token purchase?",
    default: false,
  });

  if (!wantsBuy) return null;

  const amount = await number({
    message: "SOL amount to spend on initial buy:",
    validate: (val) => {
      if (val === undefined || val === null) return "Amount is required";
      if (val <= 0) return "Amount must be greater than 0";
      if (val > 100) return "Amount seems too high. Enter amount in SOL.";
      return true;
    },
  });

  return amount ?? null;
}

/**
 * Prompt the user to confirm the buy transaction details.
 */
export async function promptConfirmBuy(
  solAmount: string,
  estimatedTokens: string,
  maxSolWithSlippage: string
): Promise<boolean> {
  console.log();
  console.log(`  Buy amount:       ${solAmount} SOL`);
  console.log(`  Estimated tokens: ~${estimatedTokens}`);
  console.log(`  Max cost (5% slippage): ${maxSolWithSlippage} SOL`);
  console.log();

  return confirm({
    message: "Confirm buy transaction?",
    default: true,
  });
}

/**
 * Prompt the user whether to retry a failed transaction.
 */
export async function promptRetry(errorMessage: string): Promise<boolean> {
  console.log();
  console.log(`  Error: ${errorMessage}`);
  console.log();

  return confirm({
    message: "Retry the transaction?",
    default: true,
  });
}
