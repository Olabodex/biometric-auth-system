#!/bin/bash
# This sandbox environment blocks direct downloads from binaries.soliditylang.org.
# Hardhat normally downloads the solc compiler binary from there on first compile.
# Workaround: install solc via npm (allowed registry) and manually seed Hardhat's
# compiler cache so it skips the network download entirely.
#
# You will NOT need this script on your own machine with normal internet access —
# Hardhat will just download the compiler automatically there. This is only needed
# inside this sandboxed build environment.

set -e

SOLC_VERSION="0.8.20"
BUILD_ID="commit.a1b79de6"
CACHE_DIR="$HOME/.cache/hardhat-nodejs/compilers-v2"
SOLC_JS="./node_modules/solc/soljson.js"

if [ ! -f "$SOLC_JS" ]; then
  echo "Installing solc@$SOLC_VERSION via npm..."
  npm install --save-dev solc@$SOLC_VERSION
fi

for PLATFORM in wasm linux-amd64; do
  mkdir -p "$CACHE_DIR/$PLATFORM"
  cp "$SOLC_JS" "$CACHE_DIR/$PLATFORM/soljson-v${SOLC_VERSION}+${BUILD_ID}.js"
  cat > "$CACHE_DIR/$PLATFORM/list.json" << EOF
{
  "builds": [
    {
      "path": "soljson-v${SOLC_VERSION}+${BUILD_ID}.js",
      "version": "${SOLC_VERSION}",
      "build": "${BUILD_ID}",
      "longVersion": "${SOLC_VERSION}+${BUILD_ID}",
      "keccak256": "",
      "sha256": "",
      "urls": []
    }
  ],
  "releases": { "${SOLC_VERSION}": "soljson-v${SOLC_VERSION}+${BUILD_ID}.js" },
  "latestRelease": "${SOLC_VERSION}"
}
EOF
done

# Mark native binary as "does not work" so Hardhat falls back to the wasm path,
# since our cached file is a JS/wasm build, not a real native executable.
touch "$CACHE_DIR/linux-amd64/soljson-v${SOLC_VERSION}+${BUILD_ID}.js.does.not.work"

echo "Compiler cache seeded. Run 'npx hardhat compile' now."
