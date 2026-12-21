# BioChain — Biometric-Enabled Blockchain Authentication System

[Launch BioChain](https://biometric-auth-system.vercel.app/) · [Engineering notes and test results](docs/DEMO.md) · [API reference](https://biometric-auth-system-1.onrender.com/docs)

![BioChain landing page](docs/biochain-demo.png)

Try the guided transfer with one profile and simulated BIO. The live backend uses browser-scoped profiles, encrypted PostgreSQL storage, short-lived sessions and single-use transfer intents. The server requires an additional passkey assertion for transfers of 100 BIO or more. The camera-free simulator illustrates the default face matching threshold.

Final year project prototype: a web-based system that binds **facial biometric
verification** to **cryptocurrency transaction authorization** on the
**Ethereum Sepolia testnet**, addressing the wallet-security gap identified
in Chapter 2 (current wallets rely solely on private key possession, with no
cryptographic link between the actual transaction initiator and the
registered owner).

## Architecture

```
biometric-auth-system/
├── contracts/      Solidity smart contract (Hardhat) — BiometricAuth.sol
├── backend/        FastAPI service — encryption, mock-IPFS, face matching,
│                   blockchain interaction (web3.py)
└── frontend/       React (Vite) app — face capture (face-api.js), wallet
                    dashboard, transaction flow
```

### How a transaction is authorized

1. The server issues a three-minute intent for a specific sender, recipient, amount and wallet session.
2. The browser checks for a head turn and return or one complete blink and extracts a descriptor. For larger transfers, the server also verifies a WebAuthn assertion bound to the intent.
3. The backend consumes the intent and compares the descriptor with the decrypted enrollment template.
4. After a match the verifier submits the encrypted enrollment template’s hash. The smart contract checks the verifier, stored hash and balance before moving simulated credits.
5. The dashboard shows the result and links to the public receipt when available.

The browser reports liveness. A modified client can fabricate that signal. The chain relies on the backend for face matching. See the [threat model](docs/DEMO.md#design-and-trust-boundaries) before evaluating this prototype.

## Prerequisites

- Node.js 18+
- Python 3.10+
- A webcam (for the frontend's face capture)
- (For real Sepolia deployment) A free RPC URL from
  [Alchemy](https://alchemy.com) or [Infura](https://infura.io), and a
  throwaway wallet funded with Sepolia test ETH from a
  [faucet](https://sepoliafaucet.com)

## 1. Smart contract setup

```bash
cd contracts
npm install
cp .env.example .env   # fill in SEPOLIA_RPC_URL + PRIVATE_KEY when ready

# Local development (instant, free, recommended while building):
npx hardhat node                                   # in one terminal
npx hardhat run scripts/deploy.js --network localhost   # in another

# When ready for the real testnet:
npx hardhat run scripts/deploy.js --network sepolia
```

This writes `deployments/<network>.json` (contract address + verifier
address) and `deployments/BiometricAuth.abi.json`, which the backend reads
automatically.

> **Note:** if `npx hardhat compile` fails to download the Solidity
> compiler due to a restricted network, run `./setup-solc-cache.sh` first —
> this installs `solc` via npm instead and seeds Hardhat's local cache.
> This is unlikely to be necessary on a normal internet connection.

## 2. Backend setup

```bash
cd backend
python3 -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt

cp .env.example .env
# Generate your own encryption key and put it in .env:
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"

# Match NETWORK_NAME to whichever you deployed to (localhost or sepolia)
# and VERIFIER_PRIVATE_KEY to the deployer's private key.

uvicorn app.main:app --reload --port 8000
```

API docs available at `http://localhost:8000/docs` once running.

## 3. Frontend setup

```bash
cd frontend
npm install
npm run dev
```

Visit `http://localhost:5173`. The Vite dev server proxies `/api/*` to the
backend automatically (see `vite.config.js`).

## Running the whole stack

You need three terminals running concurrently:

1. `cd contracts && npx hardhat node` (skip if deploying straight to Sepolia)
2. `cd backend && source venv/bin/activate && uvicorn app.main:app --reload --port 8000`
3. `cd frontend && npm run dev`

## Switching from local Hardhat to Sepolia

1. Get a Sepolia RPC URL (Alchemy/Infura) and a funded throwaway wallet's
   private key.
2. `cd contracts`, fill in `.env`, run
   `npx hardhat run scripts/deploy.js --network sepolia`.
3. `cd backend`, update `.env`: set `RPC_URL` to your Sepolia RPC URL,
   `VERIFIER_PRIVATE_KEY` to the same deployer key, `NETWORK_NAME=sepolia`.
4. Restart the backend. No frontend changes needed — it only talks to the
   backend's API, never directly to the chain.

## Project scope note (see Chapter 1.5)

This is a demonstration prototype, not a production system. Notable
simplifications, each documented in code comments at the relevant module:

- **Mock-IPFS**: a local, content-addressed file store standing in for
  real IPFS, with an identical interface (`add`/`get`) so it can be
  swapped for a real pinning service (web3.storage, Pinata) later without
  touching any other module.
- **Simulated balances**: the smart contract tracks an internal
  "play-money" balance per user (with a `deposit()` faucet function)
  rather than transferring real testnet ETH or an ERC-20 token, to keep
  the demo self-contained.
- **Single verifier key**: one backend wallet both deploys the contract
  and signs all `registerUser`/`authorizeTransaction` calls, modeling the
  "Application Layer (Backend)" from Chapter 3.3.1.
- **Demo wallet identifier** uses a fresh random 20-byte address. The browser does not need a wallet private key. Never send real assets to a demo address.
