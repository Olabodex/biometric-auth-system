import { Wallet } from "ethers";

const STORAGE_KEY = "biochain_wallet";
const SESSION_KEY = "biochain_demo_active_session_v1";

/**
 * This is a DEMONSTRATION PROTOTYPE (see Chapter 1.5 Scope of Study).
 * Rather than requiring MetaMask installation/setup for every demo run —
 * an unnecessary barrier for an academic prototype meant to showcase the
 * biometric <-> blockchain binding, not wallet UX — we generate a real
 * Ethereum keypair client-side using ethers.js and persist it in
 * localStorage. The resulting address is a genuine, valid Ethereum
 * address; it is simply managed by the browser instead of an external
 * wallet extension. This keeps the focus of the demo on the actual
 * research contribution: biometric-bound transaction authorization.
 *
 * The private key never leaves the browser and is never sent to the
 * backend; only the public wallet address is used in API calls (the
 * backend's "verifier" account is what actually signs blockchain
 * transactions, as designed in BiometricAuth.sol).
 *
 * NOTE on multi-user demo support: a single browser can only ever
 * generate/hold ONE private key (STORAGE_KEY below) — that's the keypair
 * created at the moment someone enrolls from this device. Logging back in
 * as a PREVIOUSLY enrolled user (who may have enrolled from this device
 * or a different one) does not require their private key at all: nothing
 * in the verify/transaction flow signs anything client-side. We only need
 * to remember which address is the "active session" so API calls use the
 * right identity. SESSION_KEY tracks that, independent of which (if any)
 * keypair this browser happens to own.
 */
export function getOrCreateWallet() {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored) {
    const data = JSON.parse(stored);
    return new Wallet(data.privateKey);
  }
  const wallet = Wallet.createRandom();
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ privateKey: wallet.privateKey, address: wallet.address })
  );
  return wallet;
}

export function clearWallet() {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(SESSION_KEY);
}

export function getStoredWalletAddress() {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (!stored) return null;
  return JSON.parse(stored).address;
}

/** The address currently "logged in" in this browser tab — set after a
 * successful registration OR after a successful login-by-face for an
 * existing user. This is what the rest of the app should treat as "the
 * current user," rather than always assuming it's the device's own
 * generated wallet. */
export function setActiveSession(address) {
  if (address) {
    localStorage.setItem(SESSION_KEY, address);
  } else {
    localStorage.removeItem(SESSION_KEY);
  }
}

export function getActiveSession() {
  return localStorage.getItem(SESSION_KEY);
}
