const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("Deploying contracts with account:", deployer.address);

  const balance = await hre.ethers.provider.getBalance(deployer.address);
  console.log("Account balance:", hre.ethers.formatEther(balance), "ETH");

  // The deployer wallet also acts as the "verifier" (backend service wallet)
  // for this demo. In a larger production system these would be separate
  // keys, but for a final year project prototype, one service wallet that
  // both deploys and later calls registerUser/authorizeTransaction keeps
  // the setup simple and matches the "Application Layer (Backend)" role
  // described in Chapter 3.
  const verifierAddress = deployer.address;

  const BiometricAuth = await hre.ethers.getContractFactory("BiometricAuth");
  const contract = await BiometricAuth.deploy(verifierAddress);
  await contract.waitForDeployment();

  const contractAddress = await contract.getAddress();
  console.log("BiometricAuth deployed to:", contractAddress);
  console.log("Verifier (backend service wallet):", verifierAddress);

  // Write deployment info so the backend can pick it up automatically
  const deploymentInfo = {
    network: hre.network.name,
    contractAddress,
    verifierAddress,
    deployerAddress: deployer.address,
    deployedAt: new Date().toISOString(),
  };

  const outputDir = path.join(__dirname, "..", "deployments");
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(
    path.join(outputDir, `${hre.network.name}.json`),
    JSON.stringify(deploymentInfo, null, 2)
  );

  // Also copy the ABI so the backend can load it directly
  const artifact = await hre.artifacts.readArtifact("BiometricAuth");
  fs.writeFileSync(
    path.join(outputDir, "BiometricAuth.abi.json"),
    JSON.stringify(artifact.abi, null, 2)
  );

  console.log("\nDeployment info saved to deployments/" + hre.network.name + ".json");
  console.log("ABI saved to deployments/BiometricAuth.abi.json");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
