from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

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

# In a real deployment this should be locked to the actual frontend origin.
# Left open here for local development convenience across localhost ports.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(register.router)
app.include_router(verify.router)
app.include_router(transaction.router)
app.include_router(users.router)
app.include_router(stats.router)


@app.get("/api/health")
def health_check():
    return {"status": "ok"}
