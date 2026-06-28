const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("BiometricAuth", function () {
  let contract, owner, verifier, user1, user2, attacker;
  const templateHash1 = ethers.keccak256(ethers.toUtf8Bytes("user1-face-template-encrypted"));
  const templateHash2 = ethers.keccak256(ethers.toUtf8Bytes("user2-face-template-encrypted"));
  const wrongHash = ethers.keccak256(ethers.toUtf8Bytes("wrong-template"));

  beforeEach(async function () {
    [owner, verifier, user1, user2, attacker] = await ethers.getSigners();
    const BiometricAuth = await ethers.getContractFactory("BiometricAuth");
    contract = await BiometricAuth.deploy(verifier.address);
    await contract.waitForDeployment();
  });

  describe("Deployment", function () {
    it("sets the right owner and verifier", async function () {
      expect(await contract.owner()).to.equal(owner.address);
      expect(await contract.verifier()).to.equal(verifier.address);
    });
  });

  describe("User Registration", function () {
    it("allows the verifier to register a user", async function () {
      await expect(
        contract.connect(verifier).registerUser(user1.address, templateHash1, "mock-ipfs://cid1")
      )
        .to.emit(contract, "UserRegistered")
        .withArgs(user1.address, templateHash1, "mock-ipfs://cid1", anyValue());

      expect(await contract.isRegistered(user1.address)).to.equal(true);
      expect(await contract.getTemplateHash(user1.address)).to.equal(templateHash1);
    });

    it("rejects registration from anyone other than the verifier", async function () {
      await expect(
        contract.connect(attacker).registerUser(user1.address, templateHash1, "mock-ipfs://cid1")
      ).to.be.revertedWith("BiometricAuth: caller is not the authorized verifier");
    });

    it("rejects double registration of the same user", async function () {
      await contract.connect(verifier).registerUser(user1.address, templateHash1, "mock-ipfs://cid1");
      await expect(
        contract.connect(verifier).registerUser(user1.address, templateHash1, "mock-ipfs://cid1")
      ).to.be.revertedWith("BiometricAuth: user already registered");
    });

    it("rejects an empty template hash", async function () {
      await expect(
        contract.connect(verifier).registerUser(user1.address, ethers.ZeroHash, "mock-ipfs://cid1")
      ).to.be.revertedWith("BiometricAuth: empty template hash");
    });
  });

  describe("Transaction Authorization", function () {
    beforeEach(async function () {
      await contract.connect(verifier).registerUser(user1.address, templateHash1, "mock-ipfs://cid1");
      await contract.connect(verifier).registerUser(user2.address, templateHash2, "mock-ipfs://cid2");
      await contract.connect(verifier).deposit(user1.address, 1000);
    });

    it("authorizes a transaction when the template hash matches", async function () {
      await expect(
        contract.connect(verifier).authorizeTransaction(user1.address, user2.address, 300, templateHash1)
      ).to.emit(contract, "TransactionAuthorized");

      expect(await contract.balances(user1.address)).to.equal(700);
      expect(await contract.balances(user2.address)).to.equal(300);
    });

    it("REJECTS a transaction when the presented biometric hash does NOT match (core security property)", async function () {
      const tx = await contract.connect(verifier).authorizeTransaction(
        user1.address,
        user2.address,
        300,
        wrongHash // attacker/spoofed biometric does not match registered hash
      );
      await expect(tx).to.emit(contract, "TransactionRejected");

      // balances unchanged
      expect(await contract.balances(user1.address)).to.equal(1000);
      expect(await contract.balances(user2.address)).to.equal(0);
    });

    it("rejects transaction if caller is not the verifier", async function () {
      await expect(
        contract.connect(attacker).authorizeTransaction(user1.address, user2.address, 300, templateHash1)
      ).to.be.revertedWith("BiometricAuth: caller is not the authorized verifier");
    });

    it("rejects transaction if amount exceeds balance", async function () {
      const tx = await contract.connect(verifier).authorizeTransaction(
        user1.address,
        user2.address,
        99999,
        templateHash1
      );
      await expect(tx).to.emit(contract, "TransactionRejected");
      expect(await contract.balances(user1.address)).to.equal(1000);
    });

    it("records transaction history correctly", async function () {
      await contract.connect(verifier).authorizeTransaction(user1.address, user2.address, 100, templateHash1);
      await contract.connect(verifier).authorizeTransaction(user1.address, user2.address, 200, templateHash1);

      const count = await contract.getUserTransactionCount(user1.address);
      expect(count).to.equal(2);

      const [to, amount, , success] = await contract.getUserTransactionAt(user1.address, 0);
      expect(to).to.equal(user2.address);
      expect(amount).to.equal(100);
      expect(success).to.equal(true);
    });
  });

  describe("Verifier Management", function () {
    it("allows owner to update verifier", async function () {
      await contract.connect(owner).setVerifier(user1.address);
      expect(await contract.verifier()).to.equal(user1.address);
    });

    it("rejects verifier update from non-owner", async function () {
      await expect(contract.connect(attacker).setVerifier(user1.address)).to.be.revertedWith(
        "BiometricAuth: caller is not owner"
      );
    });
  });
});

// Minimal helper since hardhat-chai-matchers anyValue import path varies by version
function anyValue() {
  return require("@nomicfoundation/hardhat-chai-matchers/withArgs").anyValue;
}
