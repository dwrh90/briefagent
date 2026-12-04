import { PrivateKey } from "@hiero-ledger/sdk";
import fs from "node:fs";
const priv = PrivateKey.generateECDSA();
const pub = priv.publicKey;
const evm = pub.toEvmAddress();
const env = [
  "# BriefAgent — Hedera TESTNET operator (agent-owned, NOT Yardan's wallet)",
  "# Generated 2026-12-04. Fund via web faucet, then fill HEDERA_ACCOUNT_ID.",
  "# NEVER commit this file. Testnet only.",
  `HEDERA_PRIVATE_KEY=${priv.toString()}`,
  `HEDERA_PUBLIC_KEY=${pub.toString()}`,
  `HEDERA_EVM_ADDRESS=${evm}`,
  "# HEDERA_ACCOUNT_ID=0.0.",
  "HEDERA_NETWORK=testnet",
  "",
].join("\n");
fs.writeFileSync(".env", env, { mode: 0o600 });
console.log("EVM_ADDRESS=" + evm);
console.log("PUBLIC_KEY=" + pub.toString());
console.log("DER_KEY_TYPE=ECDSA-secp256k1");
console.log("env_written=.env mode=600");
