"""Run with python -m unittest test_demo after installing httpx."""
import os
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

from cryptography.fernet import Fernet
from fastapi.testclient import TestClient


class DemoTest(unittest.TestCase):
    def test_browser_isolation(self):
        with tempfile.TemporaryDirectory() as root, patch.dict(os.environ, {
            "DATABASE_URL": "sqlite:///" + root + "/test.db",
            "MOCK_IPFS_DIR": root,
            "TEMPLATE_ENCRYPTION_KEY": Fernet.generate_key().decode(),
            "ENFORCE_FACE_UNIQUENESS": "true",
        }):
            chain = Mock()
            chain.is_registered.return_value = False
            chain.register_user.return_value = "0x1234"
            with patch.dict(sys.modules, {"app.services.blockchain_service": Mock(blockchain_service=chain)}):
                from app.main import app
                from app.database import engine
                try:
                    with TestClient(app) as client:
                        self.exercise(client, chain)
                finally:
                    engine.dispose()

    def exercise(self, client, chain):
        a, b = [{"Authorization": "Bearer " + c * 64} for c in "ab"]
        x, y, z = ["0x" + c * 40 for c in "123"]
        face = dict(face_descriptor=[0.1] * 128, liveness_passed=True)
        profile = dict(full_name="Example Person", email="sample@example.com", **face)
        self.assertEqual(client.get("/api/users").status_code, 401)
        for headers, wallet in [(a, x), (b, y)]:
            res = client.post("/api/register", headers=headers, json=dict(profile, wallet_address=wallet))
            self.assertEqual(res.status_code, 200, res.text)
            headers["X-Session"] = res.json()["session_token"]
            users = client.get("/api/users", headers=headers)
            self.assertIn("no-store", users.headers["cache-control"])
            self.assertEqual([u["wallet_address"] for u in users.json()], [wallet])
        login = dict(face, wallet_address=x)
        self.assertTrue(client.post("/api/verify", headers=a, json=login).json()["matched"])
        for path in ["users/"+x, "stats?wallet_address="+x, "transaction/history/"+x, "transaction/balance/"+x]:
            self.assertEqual(client.get("/api/"+path, headers=b).status_code, 404)
        transfer = dict(face, amount=1, from_wallet=y, to_wallet=x)
        for path, data in [("verify", login), ("verify", dict(login, liveness_passed=False)),
                           ("users/"+x+"/delete", login), ("transaction/deposit", dict(wallet_address=x, amount=1)),
                           ("transaction/authorize", transfer),
                           ("transaction/authorize", dict(transfer, from_wallet=x, to_wallet=y))]:
            self.assertEqual(client.post("/api/"+path, headers=b, json=data).status_code, 404)
        chain.authorize_transaction.assert_not_called()
        chain.deposit.assert_not_called()
        for headers, count in [(a, 1), (b, 0)]:
            self.assertEqual(client.get("/api/stats", headers=headers).json()["system"]["total_attempts"], count)
        other = dict(profile, temporary=True, full_name="Second Person", email="second@example.com", wallet_address=z,
                     face_descriptor=[0.4]*128)
        self.assertEqual(client.post("/api/register", headers=b, json=other).status_code, 200)
        chain.is_registered.return_value = True
        chain.get_balance.return_value = 500
        chain.authorize_transaction.return_value = ("0xabc", True)
        chain.explorer_tx_url.return_value = None
        target = dict(transfer, to_wallet=z)
        intent = client.post("/api/transaction/intent", headers=b, json=target).json()["intent"]
        target["intent"] = intent
        url = "/api/transaction/authorize"
        self.assertEqual(client.post(url, headers=b, json=dict(target, amount=2)).status_code, 409)
        res = client.post(url, headers=b, json=target)
        self.assertEqual(client.post(url, headers=b, json=target).status_code, 409)
        self.assertTrue(res.json()["success"])
        self.assertEqual(len(client.get("/api/transaction/history/"+z, headers=b).json()), 1)
        self.assertEqual(client.post("/api/users/"+x+"/delete", headers=a, json=login).status_code, 200)
        self.assertEqual(len(client.get("/api/users", headers=b).json()), 2)
        target["to_wallet"] = "0x000000000000000000000000000000000000dEaD"
        target.update(client.post("/api/transaction/intent", headers=b, json=target).json())
        self.assertTrue(client.post(url, headers=b, json=target).json()["success"])
        high = dict(target, amount=100)
        self.assertEqual(client.post("/api/transaction/intent", headers=b, json=high).status_code, 403)
        origin = {**b, "Origin": "https://biometric-auth-system.vercel.app"}
        url = "/api/passkeys/" + y
        setup = client.post(url+"/start", headers=origin).json()
        self.assertEqual(setup["options"]["rp"]["id"], "biometric-auth-system.vercel.app")
        invalid = {"token": setup["token"], "credential": {}}
        self.assertEqual(client.post(url+"/finish", headers=origin, json=invalid).status_code, 400)
        self.assertEqual(client.post(url+"/finish", headers=origin, json=invalid).status_code, 409)
        self.assertEqual(client.get("/api/stats/recent/"+y, headers=b).status_code, 200)
        from app.database import SessionLocal
        from app.models.db_models import Expiry
        from datetime import datetime
        with SessionLocal() as db:
            db.query(Expiry).filter_by(wallet=z).update({"expires": datetime(2020,1,1)})
            db.commit()
        self.assertEqual(len(client.get("/api/users", headers=b).json()), 1)
        client.post("/api/logout", headers=b)
        self.assertEqual(client.get("/api/transaction/history/"+y, headers=b).status_code, 401)
