from typing import Optional

from web3 import Web3
from web3.middleware import ExtraDataToPOAMiddleware

from app.config import load_contract_abi, load_contract_address, settings

# Block explorer base URLs, keyed by EIP-155 chain ID. Local development
# chains (Hardhat/Anvil, 31337) are deliberately absent: their blocks exist
# only on your machine, so there is no public explorer that could resolve a
# tx hash. Callers must treat a missing entry as "no link available" rather
# than falling back to a mainnet URL, which would show a misleading 404.
EXPLORER_BASE_URLS = {
    1: "https://etherscan.io",
    11155111: "https://sepolia.etherscan.io",
    17000: "https://holesky.etherscan.io",
    560048: "https://hoodi.etherscan.io",
}


class BlockchainService:
    """Wraps all interaction with the BiometricAuth smart contract.

    This class plays the role of the "Application Layer (Backend)"
    described in Chapter 3.3.1 — it is the only component that holds the
    verifier private key and is therefore the only component allowed to
    call registerUser() / authorizeTransaction() on-chain.
    """

    def __init__(self) -> None:
        self.w3 = Web3(Web3.HTTPProvider(settings.rpc_url))
        # Harmless on networks that don't need POA middleware (e.g. plain
        # Sepolia); some testnets/local nodes return extraData fields that
        # trip up default block parsing without this.
        self.w3.middleware_onion.inject(ExtraDataToPOAMiddleware, layer=0)

        if not self.w3.is_connected():
            raise RuntimeError(
                f"Could not connect to blockchain RPC at {settings.rpc_url}. "
                "Is your Hardhat node / RPC provider running and reachable?"
            )

        self.contract_address = Web3.to_checksum_address(load_contract_address())
        self.abi = load_contract_abi()
        self.contract = self.w3.eth.contract(address=self.contract_address, abi=self.abi)

        self.verifier_account = self.w3.eth.account.from_key(settings.verifier_private_key)
        self.verifier_address = self.verifier_account.address

        # Cached once at startup: the chain we are actually connected to
        # decides which block explorer (if any) can resolve our tx hashes.
        self.chain_id = self.w3.eth.chain_id

    def explorer_tx_url(self, tx_hash: Optional[str]) -> Optional[str]:
        """Public block-explorer URL for a transaction hash.

        Returns None when there is nothing sensible to link to — either no
        hash was recorded, or the active chain is a local/unknown network
        with no public explorer. Callers should omit the link entirely in
        that case rather than rendering a dead one.
        """
        if not tx_hash:
            return None
        base = EXPLORER_BASE_URLS.get(self.chain_id)
        if not base:
            return None
        # web3.py v7 returns HexBytes.hex() WITHOUT a 0x prefix, while hashes
        # read back from the database may already carry one. Normalize so the
        # URL always has exactly one prefix.
        normalized = tx_hash if tx_hash.startswith("0x") else f"0x{tx_hash}"
        return f"{base}/tx/{normalized}"

    def _build_tx(self, function_call):
        # Storage writes vary by operation and network gas schedule.
        sender = {"from": self.verifier_address}
        estimate = function_call.estimate_gas(sender)
        return function_call.build_transaction({
            **sender,
            "nonce": self.w3.eth.get_transaction_count(self.verifier_address, "pending"),
            "gas": estimate + (estimate + 4) // 5,
        })

    def _send_tx(self, function_call) -> str:
        """Builds, signs, and sends a transaction from the verifier account.
        Returns the transaction hash (hex string)."""
        tx = self._build_tx(function_call)
        signed = self.w3.eth.account.sign_transaction(tx, private_key=settings.verifier_private_key)
        tx_hash = self.w3.eth.send_raw_transaction(signed.raw_transaction)
        receipt = self.w3.eth.wait_for_transaction_receipt(tx_hash, timeout=120)
        if receipt.status != 1:
            raise RuntimeError(f"Transaction {tx_hash.hex()} reverted on-chain.")
        return tx_hash.hex()

    def is_registered(self, wallet_address: str) -> bool:
        return self.contract.functions.isRegistered(
            Web3.to_checksum_address(wallet_address)
        ).call()

    def register_user(self, wallet_address: str, template_hash_hex: str, template_uri: str) -> str:
        """template_hash_hex must be a 0x-prefixed 32-byte hex string."""
        fn = self.contract.functions.registerUser(
            Web3.to_checksum_address(wallet_address),
            bytes.fromhex(template_hash_hex.removeprefix("0x")),
            template_uri,
        )
        return self._send_tx(fn)

    def deposit(self, wallet_address: str, amount_wei: int) -> str:
        fn = self.contract.functions.deposit(Web3.to_checksum_address(wallet_address), amount_wei)
        return self._send_tx(fn)

    def authorize_transaction(
        self, from_wallet: str, to_wallet: str, amount_wei: int, presented_hash_hex: str
    ) -> tuple[str, bool]:
        """Calls authorizeTransaction and returns (tx_hash, on_chain_success_flag).

        on_chain_success_flag reflects the boolean *return value* of the
        contract function (whether the hash matched and the transfer went
        through), which we read from the function's return value via a
        call() BEFORE actually sending the tx, since return values from
        state-changing functions aren't directly visible from a sent tx
        receipt without decoding logs. We decode the TransactionAuthorized /
        TransactionRejected event instead, which is the reliable way to
        read the outcome.
        """
        fn = self.contract.functions.authorizeTransaction(
            Web3.to_checksum_address(from_wallet),
            Web3.to_checksum_address(to_wallet),
            amount_wei,
            bytes.fromhex(presented_hash_hex.removeprefix("0x")),
        )
        tx = self._build_tx(fn)
        signed = self.w3.eth.account.sign_transaction(tx, private_key=settings.verifier_private_key)
        tx_hash = self.w3.eth.send_raw_transaction(signed.raw_transaction)
        receipt = self.w3.eth.wait_for_transaction_receipt(tx_hash, timeout=120)

        if receipt.status != 1:
            raise RuntimeError(f"Transaction {tx_hash.hex()} reverted on-chain.")

        authorized_events = self.contract.events.TransactionAuthorized().process_receipt(receipt)
        success = len(authorized_events) > 0
        return tx_hash.hex(), success

    def get_balance(self, wallet_address: str) -> int:
        return self.contract.functions.balances(Web3.to_checksum_address(wallet_address)).call()

    def get_template_hash(self, wallet_address: str) -> str:
        result = self.contract.functions.getTemplateHash(
            Web3.to_checksum_address(wallet_address)
        ).call()
        return result.hex()


blockchain_service = BlockchainService()
