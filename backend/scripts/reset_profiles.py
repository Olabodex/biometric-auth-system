"""Clear enrolled profiles, transaction history, and biometric templates.

Usage (from the backend directory):

    ./venv/Scripts/python.exe scripts/reset_profiles.py                # dry run
    ./venv/Scripts/python.exe scripts/reset_profiles.py --yes          # do it
    ./venv/Scripts/python.exe scripts/reset_profiles.py --db localhost --yes
    ./venv/Scripts/python.exe scripts/reset_profiles.py --all-dbs --yes

Defaults to a DRY RUN: it prints what would be deleted and changes nothing
until you pass --yes.

IMPORTANT — on-chain state cannot be reset. BiometricAuth.sol has no
deregister function and registerUser() enforces
`require(!users[userAddress].registered)`, so every wallet cleared here
stays permanently registered on-chain. Re-enrolling therefore needs a NEW
wallet address, which is what happens naturally: clearing the browser's
localStorage makes wallet.js generate a fresh keypair. Reusing an old
address will fail with "already registered on-chain".

IMPORTANT — the biometric template store (storage/mock_ipfs/) is SHARED by
every SQLite database, because settings.mock_ipfs_dir does not vary with
DATABASE_URL. Deleting every file there would destroy templates still
referenced by users in a database you did not clear. So templates are
garbage-collected instead: a file is removed only when no surviving user
in ANY discovered database still points at it.
"""

import argparse
import os
import shutil
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
STORAGE_DIR = BACKEND_DIR / "storage"
MOCK_IPFS_DIR = STORAGE_DIR / "mock_ipfs"

# Cleared in FK-safe order. blob_objects holds templates only in Postgres
# mode; harmless to clear under SQLite, where it is empty by design.
TABLES = ["auth_attempts", "transaction_logs", "blob_objects", "users"]


def discover_dbs() -> list[Path]:
    return sorted(STORAGE_DIR.glob("*.db"))


def resolve_targets(args) -> list[Path]:
    if args.all_dbs:
        return discover_dbs()
    if args.db:
        p = Path(args.db)
        if not p.is_absolute():
            # Accept a bare name ("localhost" -> storage/app-localhost.db,
            # "sepolia" -> storage/app-sepolia.db, "app.db" -> storage/app.db).
            for cand in (
                STORAGE_DIR / args.db,
                STORAGE_DIR / f"{args.db}.db",
                STORAGE_DIR / f"app-{args.db}.db",
            ):
                if cand.exists():
                    p = cand
                    break
            else:
                sys.exit(f"No database matching '{args.db}' under {STORAGE_DIR}")
        return [p]

    # Default: whichever DB the backend is currently configured to use.
    from app.config import settings  # imported late so --help stays fast

    url = settings.database_url
    if not url.startswith("sqlite"):
        sys.exit(f"Active DATABASE_URL is not SQLite ({url!r}); pass --db explicitly.")
    return [Path(url.split("///", 1)[1])]


def counts(db_path: Path) -> dict[str, int]:
    out = {}
    con = sqlite3.connect(db_path)
    try:
        for t in TABLES:
            try:
                out[t] = con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
            except sqlite3.OperationalError:
                out[t] = None  # table absent in this DB
    finally:
        con.close()
    return out


def referenced_cids(db_path: Path) -> set[str]:
    """template_uri values ('mock-ipfs://<cid>') of users in this DB."""
    cids = set()
    con = sqlite3.connect(db_path)
    try:
        for (uri,) in con.execute(
            "SELECT template_uri FROM users WHERE template_uri IS NOT NULL"
        ):
            if uri and uri.startswith("mock-ipfs://"):
                cids.add(uri.removeprefix("mock-ipfs://"))
    except sqlite3.OperationalError:
        pass
    finally:
        con.close()
    return cids


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--db", help="Database to clear: a name (sepolia, localhost) or a path.")
    ap.add_argument("--all-dbs", action="store_true", help="Clear every .db under storage/.")
    ap.add_argument("--keep-templates", action="store_true",
                    help="Leave storage/mock_ipfs/ untouched.")
    ap.add_argument("--no-backup", action="store_true", help="Skip the .bak copy.")
    ap.add_argument("--yes", action="store_true", help="Actually perform the deletion.")
    args = ap.parse_args()

    targets = resolve_targets(args)
    missing = [p for p in targets if not p.exists()]
    if missing:
        sys.exit("Database file(s) not found: " + ", ".join(str(p) for p in missing))

    dry = not args.yes
    print("DRY RUN — nothing will be changed. Re-run with --yes to apply.\n" if dry else "")

    print("Databases to clear:")
    for p in targets:
        c = counts(p)
        detail = ", ".join(
            f"{t}={c[t]}" for t in TABLES if c[t] is not None
        )
        print(f"  {p.name:22} {detail}")

    # Garbage-collect templates: keep anything a SURVIVING user still needs.
    all_dbs = discover_dbs()
    survivors: set[str] = set()
    for p in all_dbs:
        if p in targets:
            continue  # its users are being deleted
        survivors |= referenced_cids(p)

    on_disk = {f.name for f in MOCK_IPFS_DIR.glob("mockcid*")} if MOCK_IPFS_DIR.exists() else set()
    to_delete = set() if args.keep_templates else (on_disk - survivors)
    kept = on_disk & survivors

    print(f"\nBiometric templates in {MOCK_IPFS_DIR.name}/: {len(on_disk)}")
    if args.keep_templates:
        print("  --keep-templates given; leaving all in place.")
    else:
        print(f"  delete {len(to_delete)} (unreferenced after clearing)")
        print(f"  keep   {len(kept)} (still referenced by users in another database)")
        for p in all_dbs:
            if p not in targets and referenced_cids(p):
                print(f"           e.g. still needed by {p.name}")
                break

    if dry:
        print("\nNothing changed. Add --yes to apply.")
        return

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    for p in targets:
        if not args.no_backup:
            bak = p.with_suffix(f".db.bak-{stamp}")
            shutil.copy2(p, bak)
            print(f"\nBacked up {p.name} -> {bak.name}")

        con = sqlite3.connect(p)
        try:
            for t in TABLES:
                try:
                    con.execute(f"DELETE FROM {t}")
                except sqlite3.OperationalError:
                    pass  # table absent
            con.commit()
            con.execute("VACUUM")
        finally:
            con.close()
        print(f"Cleared {p.name}")

    removed = 0
    for name in sorted(to_delete):
        try:
            os.remove(MOCK_IPFS_DIR / name)
            removed += 1
        except OSError as exc:
            print(f"  could not remove {name}: {exc}")
    if not args.keep_templates:
        print(f"Removed {removed} biometric template file(s); kept {len(kept)}.")

    print(
        "\nDone.\n"
        "\nNEXT STEPS:\n"
        "  1. In the browser, clear localStorage so a fresh wallet is generated:\n"
        "       localStorage.clear()  (DevTools console, on the app's origin)\n"
        "     Old addresses stay registered on-chain and cannot re-enrol.\n"
        "  2. Restart the backend if it is running.\n"
    )


if __name__ == "__main__":
    sys.path.insert(0, str(BACKEND_DIR))
    main()
