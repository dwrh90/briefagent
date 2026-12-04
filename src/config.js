import "dotenv/config";

export const CONFIG = {
  port: parseInt(process.env.PORT || "3000", 10),
  host: process.env.HOST || "0.0.0.0",
  accountId: process.env.HEDERA_ACCOUNT_ID || "",
  // ECDSA private key of the agent's own testnet account. NEVER commit.
  privateKey: process.env.HEDERA_PRIVATE_KEY || "",
  topicId: process.env.HEDERA_LEDGER_TOPIC_ID || "",
  publicUrl: (process.env.PUBLIC_URL || "").replace(/\/$/, ""),
  facilitatorUrl:
    process.env.FACILITATOR_URL || "https://api.testnet.blocky402.com",
  // Price per brief, finalized 4 Dec 2026 (see README economic model):
  // HBAR $0.0498 -> 0.05 HBAR ~= $0.0025 revenue vs ~$0.0008 HCS write cost.
  priceTinybars: process.env.PRICE_TINYBARS || "5000000",
  priceHbar: 0.05,
  network: "hedera:testnet",
  mirrorNode: "https://testnet.mirrornode.hedera.com",
};

export function isConfigured() {
  return Boolean(CONFIG.accountId && CONFIG.privateKey);
}
