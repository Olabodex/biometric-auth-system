// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title BiometricAuth
 * @notice Final Year Project — Development of a Blockchain-based Biometric
 *         Authentication System.
 *
 * @dev Design rationale (maps to Chapter 3 architecture):
 *      - Raw biometric data NEVER touches this contract or the chain.
 *      - Only a cryptographic hash of the encrypted biometric template
 *        (the "templateHash") is stored on-chain, alongside a pointer
 *        ("templateURI") to where the encrypted template itself lives
 *        off-chain (mock-IPFS / real IPFS).
 *      - The backend performs the actual biometric MATCH off-chain
 *        (face embedding comparison) because that computation is not
 *        feasible to run inside the EVM. Once the backend confirms a
 *        live, matching biometric sample, it calls authorizeTransaction()
 *        as a relayer, providing the matched templateHash as proof that
 *        a biometric check was performed for that user.
 *      - The contract enforces that the templateHash supplied at
 *        authorization time MATCHES the templateHash stored at
 *        registration time. This is the on-chain "cryptographic binding"
 *        between biometric identity and transaction authorization that
 *        your literature review (2.5.4) identifies as the research gap.
 */
contract BiometricAuth {
    address public owner;

    struct User {
        bool registered;
        bytes32 templateHash;   // hash of encrypted biometric template
        string templateURI;     // off-chain pointer (mock-IPFS CID or real CID)
        uint256 registeredAt;
    }

    struct TransactionRecord {
        address user;
        address to;
        uint256 amount;
        bytes32 templateHashUsed;
        uint256 timestamp;
        bool success;
    }

    mapping(address => User) private users;
    mapping(address => uint256) public balances; // simulated internal wallet balance (testnet play-money)

    TransactionRecord[] public transactions;
    mapping(address => uint256[]) private userTransactionIndices;

    // Only this address (the backend service wallet) may attest that a
    // biometric check passed. This models the "Application Layer (Backend)"
    // from Chapter 3, which is the only component allowed to confirm a
    // liveness + match result.
    address public verifier;

    event UserRegistered(address indexed user, bytes32 templateHash, string templateURI, uint256 timestamp);
    event TransactionAuthorized(address indexed user, address indexed to, uint256 amount, uint256 timestamp);
    event TransactionRejected(address indexed user, string reason, uint256 timestamp);
    event Deposit(address indexed user, uint256 amount);
    event VerifierUpdated(address indexed oldVerifier, address indexed newVerifier);

    modifier onlyOwner() {
        require(msg.sender == owner, "BiometricAuth: caller is not owner");
        _;
    }

    modifier onlyVerifier() {
        require(msg.sender == verifier, "BiometricAuth: caller is not the authorized verifier");
        _;
    }

    constructor(address _verifier) {
        owner = msg.sender;
        verifier = _verifier;
    }

    function setVerifier(address newVerifier) external onlyOwner {
        require(newVerifier != address(0), "BiometricAuth: zero address");
        emit VerifierUpdated(verifier, newVerifier);
        verifier = newVerifier;
    }

    /**
     * @notice Registers a user's biometric template hash on-chain.
     * @dev Called by the backend AFTER it has captured, checked liveness,
     *      extracted features, generated a template, encrypted it, and
     *      stored it off-chain. Only the hash + pointer arrive here.
     */
    function registerUser(address userAddress, bytes32 templateHash, string calldata templateURI)
        external
        onlyVerifier
    {
        require(userAddress != address(0), "BiometricAuth: zero address");
        require(!users[userAddress].registered, "BiometricAuth: user already registered");
        require(templateHash != bytes32(0), "BiometricAuth: empty template hash");

        users[userAddress] = User({
            registered: true,
            templateHash: templateHash,
            templateURI: templateURI,
            registeredAt: block.timestamp
        });

        emit UserRegistered(userAddress, templateHash, templateURI, block.timestamp);
    }

    function isRegistered(address userAddress) external view returns (bool) {
        return users[userAddress].registered;
    }

    function getTemplateHash(address userAddress) external view returns (bytes32) {
        return users[userAddress].templateHash;
    }

    function getTemplateURI(address userAddress) external view returns (string memory) {
        require(users[userAddress].registered, "BiometricAuth: user not registered");
        return users[userAddress].templateURI;
    }

    /**
     * @notice Simulated faucet/deposit so the demo wallet has a play-money
     *         balance to send around on the testnet without needing a
     *         second token contract. Anyone can top up any registered
     *         user's simulated balance (it's a demo, not a real asset).
     */
    function deposit(address userAddress, uint256 amount) external {
        require(users[userAddress].registered, "BiometricAuth: user not registered");
        balances[userAddress] += amount;
        emit Deposit(userAddress, amount);
    }

    /**
     * @notice Authorizes and records a transaction ONLY if the
     *         templateHash presented matches the one stored at
     *         registration. This is the on-chain enforcement of
     *         "biometric-bound transaction authorization."
     * @dev Called by the backend (verifier) after a successful live
     *      biometric match for `userAddress`.
     */
    function authorizeTransaction(
        address userAddress,
        address to,
        uint256 amount,
        bytes32 presentedTemplateHash
    ) external onlyVerifier returns (bool) {
        require(users[userAddress].registered, "BiometricAuth: user not registered");
        require(to != address(0), "BiometricAuth: invalid recipient");

        bool matched = (users[userAddress].templateHash == presentedTemplateHash);

        if (!matched) {
            emit TransactionRejected(userAddress, "Biometric template mismatch", block.timestamp);
            transactions.push(TransactionRecord({
                user: userAddress,
                to: to,
                amount: amount,
                templateHashUsed: presentedTemplateHash,
                timestamp: block.timestamp,
                success: false
            }));
            userTransactionIndices[userAddress].push(transactions.length - 1);
            return false;
        }

        if (balances[userAddress] < amount) {
            emit TransactionRejected(userAddress, "Insufficient simulated balance", block.timestamp);
            transactions.push(TransactionRecord({
                user: userAddress,
                to: to,
                amount: amount,
                templateHashUsed: presentedTemplateHash,
                timestamp: block.timestamp,
                success: false
            }));
            userTransactionIndices[userAddress].push(transactions.length - 1);
            return false;
        }

        balances[userAddress] -= amount;
        balances[to] += amount;

        transactions.push(TransactionRecord({
            user: userAddress,
            to: to,
            amount: amount,
            templateHashUsed: presentedTemplateHash,
            timestamp: block.timestamp,
            success: true
        }));
        userTransactionIndices[userAddress].push(transactions.length - 1);

        emit TransactionAuthorized(userAddress, to, amount, block.timestamp);
        return true;
    }

    function getUserTransactionCount(address userAddress) external view returns (uint256) {
        return userTransactionIndices[userAddress].length;
    }

    function getUserTransactionAt(address userAddress, uint256 index)
        external
        view
        returns (address to, uint256 amount, uint256 timestamp, bool success)
    {
        uint256 idx = userTransactionIndices[userAddress][index];
        TransactionRecord storage record = transactions[idx];
        return (record.to, record.amount, record.timestamp, record.success);
    }

    function getTotalTransactionCount() external view returns (uint256) {
        return transactions.length;
    }
}
