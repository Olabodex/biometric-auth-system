// The verifier signs demo calls. No visitor signing key is needed.
const KEY = "biochain_session_v2";
export function setActiveSession(address, token, distance = null) {
  if (address && token) {
    sessionStorage.setItem(KEY, JSON.stringify({ address, token, distance }));
  } else {
    sessionStorage.removeItem(KEY);
  }
}
export function session() {
  return JSON.parse(sessionStorage.getItem(KEY) || "null");
}
export function getActiveSession() {
  return session()?.address;
}
export function newAddress() {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return "0x" + Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
