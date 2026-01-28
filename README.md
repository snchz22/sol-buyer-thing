# Pump Launcher

Interactive CLI tool to launch tokens on [Pump.fun](https://pump.fun) via Solana. Supports Token-2022, Mayhem Shield MEV protection, and initial buy transactions.

## Features

- **Token creation** via `create_v2` instruction (Token-2022)
- **Initial buy** on the bonding curve with slippage protection
- **Mayhem Shield** MEV protection (optional)
- **IPFS metadata** upload via Pinata
- **Interactive prompts** for token details, cost confirmation, and retry flows
- **Automated test suite** with offline unit tests and on-chain E2E tests

## Quick Start

```bash
npm install
cp .env.example .env
# Fill in .env with your keys (see Configuration below)
npm start
```

## Configuration

Copy `.env.example` to `.env` and fill in:

| Variable | Required | Description |
|---|---|---|
| `PRIVATE_KEY` | Yes | Base58-encoded Solana private key |
| `RPC_URL` | Yes | Solana RPC endpoint (use Helius, Quicknode, etc.) |
| `PINATA_API_KEY` | Yes | Pinata API key for IPFS uploads |
| `PINATA_SECRET` | Yes | Pinata API secret |
| `PRIORITY_FEE` | No | Priority fee in micro-lamports (default: 100000) |

**RPC Provider:** The public Solana RPC (`api.mainnet-beta.solana.com`) rate-limits aggressively. Use a dedicated provider like [Helius](https://helius.dev) (free tier: 1M credits).

## Usage

### Interactive CLI

```bash
npm start
```

Walks you through:
1. Enter token name, symbol, description
2. Select token image (png/jpg/gif/webp)
3. Toggle Mayhem Shield MEV protection
4. Review estimated cost and confirm
5. Token is created on-chain
6. Optionally make an initial buy

### Testing

```bash
# Offline unit tests only (no .env needed)
npm run test:offline

# Full suite: offline + on-chain E2E
npm test
```

The offline tests validate PDA derivations, instruction encoding, bonding curve math, and utility functions. The on-chain tests create a real token and perform a buy.

## Project Structure

```
src/
  index.ts                  # Interactive CLI orchestrator
  config.ts                 # Env var loading + re-exports constants
  constants.ts              # Program IDs, fee recipients, protocol constants
  types.ts                  # Shared TypeScript interfaces
  wallet.ts                 # Keypair loading from base58 PRIVATE_KEY
  ipfs.ts                   # Pinata upload (image + metadata JSON)
  pda.ts                    # All PDA derivations (Pump, Mayhem, Fee, ATAs)
  cost.ts                   # Cost estimation + bonding curve parsing/math
  transaction.ts            # Transaction building, priority fees, retry logic
  prompts.ts                # Interactive CLI prompt definitions
  utils.ts                  # Formatting, display, validation helpers
  instructions/
    createV2.ts             # create_v2 instruction builder (manual Borsh)
    buy.ts                  # buy instruction builder + ATA creation helper
  test.ts                   # Automated test suite (offline + on-chain)
  mainnet-test.ts           # Focused mainnet E2E test
```

## Technical Details

### Program IDs

| Program | Address |
|---|---|
| Pump.fun | `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P` |
| Mayhem Shield | `MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e` |
| Fee Program | `pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ` |
| Token-2022 | `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb` |

### Instructions

**create_v2** (16 accounts, 5 args)
- Creates a new Token-2022 mint with bonding curve
- Args: name, symbol, uri, creator, is_mayhem_mode
- Discriminator: `[214, 144, 76, 236, 95, 139, 49, 180]`

**buy** (16 accounts, 3 args)
- Buys tokens from the bonding curve using constant-product AMM formula
- Args: amount, max_sol_cost, track_volume
- Discriminator: `[102, 6, 61, 18, 1, 218, 235, 234]`
- Requires user ATA to exist (created idempotently before buy)

### Bonding Curve

Uses constant-product formula (x * y = k):
```
tokensOut = (virtualTokenReserves * solIn) / (virtualSolReserves + solIn)
```

Account layout (151 bytes):
- 8-byte discriminator
- 5 x u64 reserves/supply fields
- 1-byte complete flag
- 32-byte creator pubkey
- 1-byte is_mayhem_mode flag
- 69 bytes reserved

### Dependencies

- `@solana/web3.js` — Transaction building, connection, keypairs
- `@solana/spl-token` — Token-2022 utilities
- `@inquirer/prompts` — Interactive CLI prompts
- `bs58` — Base58 private key decoding
- `dotenv` — Environment variable loading
- `axios` + `form-data` — Pinata REST API
- `chalk` — Colored terminal output
- `ora` — Async operation spinners

## References

- [Pump.fun Public Docs](https://github.com/pump-fun/pump-public-docs)
- [IDL: pump.json](https://github.com/pump-fun/pump-public-docs/blob/main/idl/pump.json)
- [Solana Web3.js](https://solana-labs.github.io/solana-web3.js/)

## License

MIT
