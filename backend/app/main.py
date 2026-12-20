from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from collections import deque
from threading import Lock
from time import monotonic
from fastapi.responses import JSONResponse
from app import grants, passkeys
from app.database import Base, engine
from app.routes import register, stats, transaction, users, verify

# Create DB tables on startup if they don't exist yet.
Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="Biometric-Enabled Blockchain Authentication System",
    description=(
        "Final year project backend. Implements biometric (facial) "
        "enrolment and verification bound cryptographically to "
        "transaction authorization on an Ethereum testnet."
    ),
    version="1.0.0",
)

# Per-instance burst protection. Render runs one Uvicorn process.
hits = {}
lock = Lock()


@app.middleware("http")
async def limit_writes(request, call_next):
    if request.method == "POST" and (request.url.path.startswith("/api/passkeys/") or request.url.path in {"/api/register", "/api/verify", "/api/transaction/intent", "/api/transaction/authorize", "/api/transaction/deposit"}):
        now = monotonic()
        key = (request.client.host if request.client else "unknown", request.url.path.rsplit("/", 1)[-1])
        with lock:
            for k in list(hits):
                if hits[k][-1] <= now - 60:
                    del hits[k]
            window = hits.setdefault(key, deque())
            while window and window[0] <= now - 60:
                window.popleft()
            if len(window) >= (5 if key[1] == "register" else 20):
                return JSONResponse({"detail": "Too many attempts. Try again in a minute."}, 429)
            window.append(now)
    return await call_next(request)


app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://biometric-auth-system.vercel.app", "http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type", "X-Session"],
)

app.include_router(grants.router)
app.include_router(passkeys.router)
app.include_router(register.router)
app.include_router(verify.router)
app.include_router(transaction.router)
app.include_router(users.router)
app.include_router(stats.router)


@app.get("/api/health")
def health_check():
    return {"status": "ok"}
