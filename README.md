# BioChain — Biometric-Enabled Blockchain Authentication System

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

### How a transaction is authorized (Chapter 3.3.3 data flow)

1. User initiates a transfer from the dashboard.
2. Frontend captures a live face sample via webcam, with **liveness
   detection** (blink-based, using Eye Aspect Ratio) to reject photo/replay
   spoofing.
3. Backend compares the captured 128-d face embedding against the user's
   **enrolled** embedding (fetched from encrypted off-chain storage).
4. Only if it matches does the backend submit the same biometric-template
   hash that was registered at enrolment to the smart contract's
   `authorizeTransaction()`. The contract **independently re-checks** that
   hash against the one stored at registration before moving any funds —
   this is the on-chain "cryptographic binding" between biometric identity
   and transaction authorization.
5. Transaction is recorded on-chain (success or rejection), and mirrored
   in an off-chain log for the dashboard.

Raw biometric data never touches the blockchain or leaves the backend in
plaintext — only an encrypted-template hash is anchored on-chain.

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
- **Browser-managed wallet**: instead of requiring MetaMask, the frontend
  generates and persists a real Ethereum keypair client-side (via
  ethers.js) so the demo isn't gated on wallet extension setup. The
  private key never leaves the browser or reaches the backend.
