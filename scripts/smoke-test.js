// Buyer rehearsal: a SECOND testnet account buys one brief end-to-end.
// This is a REHEARSAL only — never ledger revenue (the buyer here is a
// throwaway test account controlled by the builder, not a genuine counterparty).
//
// Required env (put them in .env.buyer, never in git):
//   BRIEF_URL=https://<public-url>          (default http://localhost:3000)
//   BUYER_ACCOUNT_ID=0.0.x
//   BUYER_PRIVATE_KEY=302e0201... (ECDSA)
//   BRIEF_TOPIC=HBAR market snapshot
//
// Run: npm run smoke
import "dotenv/config";
import { wrapFetchWithPayment } from "@x402/fetch";
import { x402Client } from "@x402/core/client";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { createClientHederaSigner, PrivateKey } from "@x402/hedera";

const BRIEF_URL = (process.env.BRIEF_URL || "http://localhost:3000").replace(/\/$/, "");
const BUYER_ACCOUNT_ID = process.env.BUYER_ACCOUNT_ID;
const BUYER_PRIVATE_KEY = process.env.BUYER_PRIVATE_KEY;
const TOPIC = process.env.BRIEF_TOPIC || "HBAR market snapshot";

if (!BUYER_ACCOUNT_ID || !BUYER_PRIVATE_KEY) {
  console.error("Set BUYER_ACCOUNT_ID and BUYER_PRIVATE_KEY (see header comment).");
  process.exit(1);
}

const signer = createClientHederaSigner(
  BUYER_ACCOUNT_ID,
  PrivateKey.fromString(BUYER_PRIVATE_KEY),
  { network: "hedera:testnet" }
);
const client = new x402Client()
  .register("hedera:*", new ExactHederaScheme(signer))
  .setSpendControls({
    allowedAssets: [{ network: "hedera:testnet", asset: "0.0.0", maxAmountPerPayment: "5000000" }],
  });
const fetchWithPayment = wrapFetchWithPayment(fetch, client);

console.log(`Buying brief "${TOPIC}" from ${BRIEF_URL} as ${BUYER_ACCOUNT_ID} ...`);
const res = await fetchWithPayment(`${BRIEF_URL}/brief`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ topic: TOPIC }),
});
console.log("HTTP:", res.status);
const paymentResponse = res.headers.get("PAYMENT-RESPONSE") || res.headers.get("X-PAYMENT-RESPONSE");
console.log("PAYMENT-RESPONSE:", paymentResponse);
const body = await res.json();
console.log("brief:", JSON.stringify(body, null, 2));
if (res.status !== 200) process.exit(1);
if (paymentResponse) {
  const decoded = JSON.parse(Buffer.from(paymentResponse, "base64").toString("utf8"));
  console.log("settlement tx:", decoded.transaction);
  console.log("verify on HashScan: https://hashscan.io/testnet/transaction/" + decoded.transaction);
}
console.log("REHEARSAL OK — do NOT record this as revenue.");
