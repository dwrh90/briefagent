// One-time setup: create the public HCS ledger topic with the agent account.
// Writes HEDERA_LEDGER_TOPIC_ID into .env (creates it if missing).
// Run: npm run create-topic
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG } from "../src/config.js";
import { createLedgerTopic } from "../src/hedera.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENV_FILE = path.join(__dirname, "..", ".env");

const { topicId, createTxId, feeTinybars } = await createLedgerTopic();
console.log("topic:", topicId);
console.log("create tx:", createTxId);
console.log("create fee (tinybars):", feeTinybars);
console.log("hashscan: https://hashscan.io/testnet/topic/" + topicId);

let env = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, "utf8") : "";
if (/^HEDERA_LEDGER_TOPIC_ID=/m.test(env)) {
  env = env.replace(/^HEDERA_LEDGER_TOPIC_ID=.*$/m, `HEDERA_LEDGER_TOPIC_ID=${topicId}`);
} else {
  env += (env.endsWith("\n") || env === "" ? "" : "\n") + `HEDERA_LEDGER_TOPIC_ID=${topicId}\n`;
}
fs.writeFileSync(ENV_FILE, env);
console.log(".env updated with HEDERA_LEDGER_TOPIC_ID=" + topicId);
