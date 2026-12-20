import { session, setActiveSession } from "../utils/wallet";
import axios from "axios";

// In local development, VITE_API_BASE_URL is unset, so this falls back to
// "/api", which Vite's dev server proxies to the local backend (see
// vite.config.js). In production (Vercel/Netlify), there is no dev
// server or proxy, so VITE_API_BASE_URL must be set to the deployed
// backend's full URL (e.g. https://biochain-backend.onrender.com/api).
const baseURL = import.meta.env.VITE_API_BASE_URL || "/api";

// This secret belongs to the browser profile, independently of face login.
const demoKey = "biochain_demo_v1";
function demoToken() {
  let token = localStorage.getItem(demoKey);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    token = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(demoKey, token);
  }
  return token;
}

const client = axios.create({
  baseURL,
  headers: { "Content-Type": "application/json" },
});

client.interceptors.request.use((config) => {
  config.headers.Authorization = `Bearer ${demoToken()}`;
  const token = session()?.token;
  if (token) config.headers["X-Session"] = token;
  config.started = performance.now();
  return config;
});

// Normalizes FastAPI's error shape ({ detail: "..." }) into a plain message
// string so components don't need to know the backend's error format.
client.interceptors.response.use(
  (response) => {
    window.dispatchEvent(new CustomEvent("bio-timing", {
      detail: { route: response.config.url.split("/").slice(1, 3).filter(x => !x.startsWith("0x")).join("/"),
        ms: Math.round(performance.now() - response.config.started) }
    }));
    return response;
  },
  (error) => {
    if (error.response?.status === 401 && session() && error.config?.headers?.["X-Session"] === session().token) {
      setActiveSession(null);
      window.location.replace("/enroll");
    }
    const detail = error?.response?.data?.detail;
    const message = typeof detail === "string" ? detail : "Something went wrong. Please try again.";
    return Promise.reject(new Error(message));
  }
);

export const api = {
  addPasskey: async (wallet) => {
    if (!window.PublicKeyCredential?.parseCreationOptionsFromJSON) throw new Error("Use a current passkey-enabled browser.");
    const path = "/passkeys/" + wallet;
    const { data } = await client.post(path + "/start");
    const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(data.options);
    const credential = await navigator.credentials.create({ publicKey });
    await client.post(path + "/finish", { token: data.token, credential: credential.toJSON() });
  },
  logout: () => client.post("/logout"),
  prepare: (payload) => client.post("/transaction/intent", payload).then(r => r.data),
  register: (payload) => client.post("/register", payload).then((r) => r.data),

  verify: (payload) => client.post("/verify", payload).then((r) => r.data),

  listUsers: () => client.get("/users").then((r) => r.data),

  getUser: (walletAddress) => client.get(`/users/${walletAddress}`).then((r) => r.data),

  // Deleting a profile requires a live biometric match proving ownership,
  // so this carries the same payload as a login. POST, not DELETE: the
  // proof is a 128-float descriptor and DELETE bodies are unreliable.
  deleteUser: (walletAddress, payload) =>
    client.post(`/users/${walletAddress}/delete`, payload).then((r) => r.data),

  deposit: (payload) => client.post("/transaction/deposit", payload).then((r) => r.data),

  getBalance: (walletAddress) =>
    client.get(`/transaction/balance/${walletAddress}`).then((r) => r.data),

  authorizeTransaction: (payload) =>
    client.post("/transaction/authorize", payload).then((r) => r.data),

  getHistory: (walletAddress) =>
    client.get(`/transaction/history/${walletAddress}`).then((r) => r.data),

  // Recognition-rate statistics. Passing a wallet also returns that user's
  // own figures alongside the demo totals.
  recent: wallet => client.get("/stats/recent/" + wallet).then(r => r.data),
  getStats: (walletAddress) =>
    client
      .get("/stats", { params: walletAddress ? { wallet_address: walletAddress } : {} })
      .then((r) => r.data),
};
