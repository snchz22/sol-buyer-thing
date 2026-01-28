import fs from "fs";
import path from "path";
import axios from "axios";
import FormData from "form-data";
import { PINATA_GATEWAY } from "./constants.js";
import type { IpfsUploadResult } from "./types.js";

/**
 * Pinata REST API base URL.
 * We use the pinning endpoints to upload files and JSON to IPFS.
 */
const PINATA_API = "https://api.pinata.cloud";

/**
 * Common headers for authenticating with the Pinata API.
 * Reads keys from environment at call time (not import time) so
 * modules can be imported without .env for offline testing.
 */
function pinataHeaders(): Record<string, string> {
  const apiKey = process.env.PINATA_API_KEY;
  const secret = process.env.PINATA_SECRET;
  if (!apiKey || !secret) {
    throw new Error(
      "PINATA_API_KEY and PINATA_SECRET must be set in .env for IPFS uploads"
    );
  }
  return {
    pinata_api_key: apiKey,
    pinata_secret_api_key: secret,
  };
}

/**
 * Upload a file to IPFS via Pinata's `pinFileToIPFS` endpoint.
 *
 * This sends the file as multipart form data. Pinata pins the file to IPFS
 * and returns the CID (Content Identifier / hash) that uniquely identifies
 * the content on the IPFS network.
 *
 * @param filePath - Absolute or relative path to the image file.
 * @returns The IPFS hash (CID) of the uploaded file.
 */
async function uploadFile(filePath: string): Promise<string> {
  const absolutePath = path.resolve(filePath);

  if (!fs.existsSync(absolutePath)) {
    throw new Error(`Image file not found: ${absolutePath}`);
  }

  const formData = new FormData();
  formData.append("file", fs.createReadStream(absolutePath));

  const response = await axios.post(
    `${PINATA_API}/pinning/pinFileToIPFS`,
    formData,
    {
      headers: {
        ...pinataHeaders(),
        ...formData.getHeaders(),
      },
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
    }
  );

  return response.data.IpfsHash;
}

/**
 * Upload a JSON object to IPFS via Pinata's `pinJSONToIPFS` endpoint.
 *
 * This is used for the token metadata JSON, which references the image
 * by its IPFS URI and contains the token name, symbol, and description.
 *
 * @param json - The JSON object to upload.
 * @returns The IPFS hash (CID) of the uploaded JSON.
 */
async function uploadJson(json: Record<string, unknown>): Promise<string> {
  const response = await axios.post(
    `${PINATA_API}/pinning/pinJSONToIPFS`,
    {
      pinataContent: json,
    },
    {
      headers: {
        ...pinataHeaders(),
        "Content-Type": "application/json",
      },
    }
  );

  return response.data.IpfsHash;
}

/**
 * Two-step IPFS upload for token metadata:
 *
 * 1. Upload the token image → get an IPFS hash
 * 2. Build a metadata JSON object with { name, symbol, description, image }
 *    where `image` points to the IPFS image URI
 * 3. Upload the metadata JSON → get a metadata IPFS hash
 * 4. Return the full gateway URL for the metadata
 *
 * The metadata URI is what gets stored on-chain and used by explorers / UIs
 * to display the token's name, image, etc.
 *
 * @param name - Token name (e.g., "My Cool Token")
 * @param symbol - Token symbol/ticker (e.g., "MCT")
 * @param description - Token description
 * @param imagePath - Path to the token image file
 * @returns Upload result with gateway URL and IPFS hashes
 */
export async function uploadTokenMetadata(
  name: string,
  symbol: string,
  description: string,
  imagePath: string
): Promise<IpfsUploadResult> {
  // Step 1: Upload the image file to IPFS
  const imageHash = await uploadFile(imagePath);
  const imageUri = `${PINATA_GATEWAY}/${imageHash}`;

  // Step 2: Build and upload the metadata JSON
  // This follows the Metaplex token metadata standard format
  const metadata = {
    name,
    symbol,
    description,
    image: imageUri,
  };

  const metadataHash = await uploadJson(metadata);
  const metadataUri = `${PINATA_GATEWAY}/${metadataHash}`;

  return {
    metadataUri,
    imageHash,
    metadataHash,
  };
}
