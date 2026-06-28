import axios from "axios";

const client = axios.create({
  baseURL: "/api",
  headers: { "Content-Type": "application/json" },
});

// Normalizes FastAPI's error shape ({ detail: "..." }) into a plain message
// string so components don't need to know the backend's error format.
client.interceptors.response.use(
  (response) => response,
  (error) => {
    const detail = error?.response?.data?.detail;
    const message = typeof detail === "string" ? detail : "Something went wrong. Please try again.";
    return Promise.reject(new Error(message));
  }
);

export const api = {
  register: (payload) => client.post("/register", payload).then((r) => r.data),

  verify: (payload) => client.post("/verify", payload).then((r) => r.data),

  listUsers: () => client.get("/users").then((r) => r.data),

  getUser: (walletAddress) => client.get(`/users/${walletAddress}`).then((r) => r.data),

  deposit: (payload) => client.post("/transaction/deposit", payload).then((r) => r.data),

  getBalance: (walletAddress) =>
    client.get(`/transaction/balance/${walletAddress}`).then((r) => r.data),

  authorizeTransaction: (payload) =>
    client.post("/transaction/authorize", payload).then((r) => r.data),

  getHistory: (walletAddress) =>
    client.get(`/transaction/history/${walletAddress}`).then((r) => r.data),
};
