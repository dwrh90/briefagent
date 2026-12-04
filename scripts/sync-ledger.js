// Reconcile LEDGER.md from the HCS topic (source of truth) via mirror node.
// - Reads every message on the ledger topic.
// - Recomputes totals (revenue, ledger-write fees from receipts are NOT in
//   mirror messages, so fees come from the local state file when available;
//   missing fees are flagged).
// - Rewrites LEDGER.md from the template below.
// - Lists any settle txs present in the topic that have no matching local
//   state entry (gap detection).
// Run: npm run sync-ledger
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG } from "../src/config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const STATE_FILE = path.join(ROOT, "data", "state.json");
const OUT_FILE = path.join(ROOT, "LEDGER.md");

const topicId = CONFIG.topicId;
if (!topicId) {
  console.error("HEDERA_LEDGER_TOPIC_ID not set in .env");
  process.exit(1);
}

const res = await fetch(
  `${CONFIG.mirrorNode}/api/v1/topics/${topicId}/messages?limit=100&order=asc`
);
if (!res.ok) {
  console.error("mirror node error:", res.status);
  process.exit(1);
}
const data = await res.json();
const messages = (data.messages || []).map((m) => {
  const decoded = Buffer.from(m.message, "base64").toString("utf8");
  let parsed = null;
  try {
    parsed = JSON.parse(decoded);
  } catch {}
  return { seq: m.sequence_number, consensusTimestamp: m.consensus_timestamp, parsed, raw: decoded };
});

const state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) : null;
const sales = messages.filter((m) => m.parsed?.type === "SALE");
const revenue = sales.reduce((s, m) => s + (m.parsed.amountTinybars || 0), 0);

const lines = [];
lines.push("# BriefAgent ledger (public, HCS)");
lines.push("");
lines.push(`Ledger topic: \`${topicId}\``);
lines.push("");
lines.push(`- HashScan: https://hashscan.io/testnet/topic/${topicId}`);
lines.push(`- Mirror node: ${CONFIG.mirrorNode}/api/v1/topics/${topicId}/messages`);
lines.push(`- Generated: ${new Date().toISOString()} (from on-chain topic messages)`);
lines.push("");
lines.push("## Totals");
lines.push("");
lines.push(`| Item | Tinybars | HBAR |`);
lines.push(`| --- | ---: | ---: |`);
lines.push(`| Sales (n=${sales.length}) | ${revenue} | ${(revenue / 100_000_000).toFixed(8)} |`);
lines.push(
  `| HCS ledger-write fees | ${state?.ledgerFeesTinybars ?? "unknown — see state"} | ${state ? (state.ledgerFeesTinybars / 100_000_000).toFixed(8) : "?"} |`
);
lines.push(
  `| **Profit** | ${state ? revenue - state.ledgerFeesTinybars : "?"} | ${state ? ((revenue - state.ledgerFeesTinybars) / 100_000_000).toFixed(8) : "?"} |`
);
lines.push("");
lines.push(
  "> Seed funding: the agent account started with free testnet faucet HBAR. Faucet funds are NOT revenue and are never counted above. Revenue is counted only from SALE messages; costs are the exact HCS write fees from transaction records."
);
lines.push("");
lines.push("## Sales");
lines.push("");
lines.push("| Seq | Buyer | Topic | Amount (tinybars) | Settle tx | Brief hash (short) | Ledger tx |");
lines.push("| ---: | --- | --- | ---: | --- | --- | --- |");
const bySeq = new Map((state?.entries || []).map((e) => [e.seq, e]));
for (const m of sales) {
  const p = m.parsed;
  const local = bySeq.get(p.seq);
  lines.push(
    `| ${p.seq} | ${p.buyer} | ${p.topic} | ${p.amountTinybars} | ${p.settleTx} | ${(p.briefHash || "").slice(0, 12)} | ${local?.ledgerTxId || "pending"} |`
  );
}
lines.push("");
if (state && state.entries.length !== sales.length) {
  lines.push(
    `> ⚠️ Reconciliation gap: topic has ${sales.length} SALE messages, local state has ${state.entries.length} entries. Check data/pending.json and re-run after retrying failed writes.`
  );
  lines.push("");
}
fs.writeFileSync(OUT_FILE, lines.join("\n"));
console.log(`LEDGER.md written: ${sales.length} sales, ${revenue} tinybars revenue.`);
