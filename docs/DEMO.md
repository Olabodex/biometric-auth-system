# BioChain engineering notes

[Open the demo](https://biometric-auth-system.vercel.app/) · [API reference](https://biometric-auth-system-1.onrender.com/docs) · [Sepolia contract](https://sepolia.etherscan.io/address/0x0F6447f4e1317eeCa9Ae949Ae5DD5397C697b71b)

## Walkthrough

1. Launch the demo and choose **Register a new identity**. Select **Use sample details**. Choose 24-hour expiry if you want the off-chain profile to be temporary.
2. Allow the webcam and follow the head-turn prompt, then face forward. Select **Single blink** to close and reopen your eyes instead. Enrollment creates a random wallet identifier and starts a 30-minute session.
3. Add 10 simulated BIO. Start a transaction for 1 BIO to **Demo recipient**, a reserved sink address. Only the contract’s internal ledger changes. No ETH goes to the recipient. The verifier pays Sepolia gas.
4. Check the receipt, authentication history and API response times. Log out and log back in to test face matching. Add a device passkey before testing a transfer of 100 BIO or more.
5. Use the trash icon and a matching capture to remove the demo profile. Delete any passkey from your device separately. Closing a tab ends local session access. Clearing site storage loses the browser’s profile list.

The landing page includes a camera-free interactive example of the matching threshold.

## Design and trust boundaries

```mermaid
flowchart LR
  A[React and face-api.js] -->|128 values over HTTPS| B[FastAPI]
  B -->|Fernet ciphertext| C[(Neon PostgreSQL)]
  C -->|Enrolled template| B
  B -->|Verifier signature and template hash| D[Sepolia contract]
  D -->|Events and receipt| B
  B -->|Result| A
```

| Control | Implementation and limits |
|---|---|
| Isolation | A random browser secret identifies a demo. Its digest scopes profiles. Anyone sharing the browser profile shares that list. |
| Authentication | Session tokens are stored in session storage, with their digests in the database. A wallet address alone cannot access the wallet API. A compromised browser can leak tokens. |
| Capture | Camera frames remain in the browser. The client sends a descriptor and reports liveness. A modified client can fabricate those signals. The motion check does not establish trusted camera provenance or defeat all replay attacks. |
| Matching | The backend decrypts the stored descriptor and compares Euclidean distance against a configured threshold, initially 0.55. The dashboard shows observed outcomes. Recognition rate does not measure false acceptance or false rejection on independently labeled samples. |
| Transfer approvals | A three-minute one-use intent binds a wallet session, sender, recipient and amount. A WebAuthn assertion with user verification is also required at 100 BIO or above. The threshold applies per transfer. |
| Blockchain | The contract checks the verifier, registered ciphertext hash and balance. It cannot observe the camera or independently verify a face. Wallet addresses, amounts, template hashes and storage references are public. |
| Retention | Temporary profiles expire after 24 hours. Subsequent profile-list requests sweep expired records in batches of 20. Unselected profiles persist until deleted. Erasing local storage alone does not delete server records. Chain records persist. |
| Abuse controls | Write limits are per observed client IP and running API process. Distributed deployments would need shared limits and trusted proxy configuration. |

## API and data model

The browser sends its demo credential in the Authorization bearer header. Wallet operations also send X-Session. Use HTTPS outside localhost. The Vercel frontend points VITE_API_BASE_URL at the Render API ending in /api. The backend allowlist and WebAuthn relying party must match the deployed origin.

| Route under /api | Purpose |
|---|---|
| POST /register, POST /verify, POST /logout | Enroll, start a session after a match, revoke a session |
| GET /users, POST /users/{wallet}/delete | List browser profiles or verify and erase a profile |
| GET /transaction/balance/{wallet}, POST /transaction/deposit | Read balance or top up simulated credits |
| POST /transaction/intent, POST /transaction/authorize | Prepare and consume a transfer approval |
| POST /passkeys/{wallet}/start and /finish | Register a passkey public key |
| GET /transaction/history/{wallet}, /stats, /stats/recent/{wallet} | Receipts, scoped aggregates and recent outcomes |

The demo_users table links a browser digest to a wallet and a template URI. PostgreSQL stores encrypted bytes in blob_objects. SQLite development uses local files. The wallet address links transaction_logs, auth_attempts, demo_grants, demo_passkeys and optional demo_expiry rows. Older unscoped profiles are excluded.

## Verification

From backend, install requirements and httpx, then run `python -m unittest test_demo`. This uses temporary SQLite storage and a mock blockchain. It exercises browser isolation, cross-wallet denial, same-browser transfers, altered amounts, reused intents, logout, expiry and invalid passkey registration. From frontend run `npm run build`. From contracts run `npm test` on Hardhat.

A separate local browser run used a virtual authenticator to enroll and approve a simulated 100 BIO transfer. The layout checks covered eight views or theme states at ten viewport sizes, 320–1440 pixels wide. These are functional checks, not biometric accuracy or security certifications.

A historical [failed registration](https://sepolia.etherscan.io/tx/0x65fb7623bc863584e15312be58ad54172fd1f849a84d81513b608bb98f6a4bbb) consumed its entire 500,000 gas allowance. Simulating the same call returned an estimate of 802,669. The updated builder added 20% headroom for a 963,203 limit and succeeded in simulation. Estimates vary. Inspect receipts for actual gas used.
