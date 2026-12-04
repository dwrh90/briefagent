// Ledger state: running totals + pending queue.
// The HCS topic is the source of truth; this file is the server's local
// mirror so /ledger and LEDGER.md can be served without a mirror-node round
// trip. If an HCS write fails, the entry is queued in data/pending.json and
// retried by scripts/sync-ledger.js — a sale is never silently dropped.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getAgentBalanceTinybars, submitLedgerMessage } from "./hedera.js";
import { CONFIG } from "./config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "..", "data");
const STATE_FILE = path.join(DATA_DIR, "state.json");
const PENDING_FILE = path.join(DATA_DIR, "pending.json");

function ensureDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function loadState() {
  ensureDir();
  if (fs.existsSync(STATE_FILE)) {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  }
  return {
    seq: 0,
    sales: 0,
    revenueTinybars: 0,
    ledgerFeesTinybars: 0,
    lastLedgerFeeTinybars: 0,
    lastLedgerTxId: null,
    topicId: CONFIG.topicId || null,
    seedFundingTinybars: null, // filled once by scripts/create-topic.js / manual check
    seedFundingNote: "faucet HBAR (free testnet funds) — NOT revenue",
    entries: [],
  };
}

export function saveState(state) {
  ensureDir();
  state.topicId = CONFIG.topicId || state.topicId;
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function loadPending() {
  ensureDir();
  if (fs.existsSync(PENDING_FILE)) return JSON.parse(fs.readFileSync(PENDING_FILE, "utf8"));
  return [];
}

function savePending(list) {
  ensureDir();
  fs.writeFileSync(PENDING_FILE, JSON.stringify(list, null, 2));
}

export function queuePending(entry) {
  const list = loadPending();
  list.push(entry);
  savePending(list);
}

// Write one batched SALE+SPEND ledger message for a settled brief sale.
// The message records the sale AND the fee of the previous ledger write
// (known from its receipt); the fee of THIS write is picked up by the next
// sale's message and by LEDGER.md reconciliation. Returns the submit result.
export async function writeSale({ buyer, topic, amountTinybars, settleTx, briefHash }) {
  const state = loadState();
  const seq = state.seq + 1;
  let balanceAfter = null;
  try {
    balanceAfter = await getAgentBalanceTinybars();
  } catch (e) {
    console.warn("[ledger] balance read failed:", e.message);
  }
  const message = {
    v: 1,
    type: "SALE",
    seq,
    ts: new Date().toISOString(),
    buyer,
    topic,
    amountTinybars: Number(amountTinybars),
    settleTx,
    briefHash,
    // Spend leg: the HCS write fee of the previous ledger message (exact,
    // from its transaction record). 0 on the first sale; this write's own
    // fee is recorded by the next sale / LEDGER.md reconciliation.
    prevLedgerFeeTinybars: state.lastLedgerFeeTinybars,
    agentBalanceAfterTinybars: balanceAfter,
  };
  try {
    const { txId, feeTinybars } = await submitLedgerMessage(message);
    state.seq = seq;
    state.sales += 1;
    state.revenueTinybars += Number(amountTinybars);
    state.ledgerFeesTinybars += feeTinybars;
    state.lastLedgerFeeTinybars = feeTinybars;
    state.lastLedgerTxId = txId;
    state.entries.push({ ...message, ledgerTxId: txId, ledgerFeeTinybars: feeTinybars });
    saveState(state);
    console.log(`[ledger] SALE #${seq} written: ${txId} (fee ${feeTinybars} tinybars)`);
    return { ok: true, txId, feeTinybars, seq };
  } catch (e) {
    console.error("[ledger] HCS write failed, queuing:", e.message);
    queuePending({ ...message, error: e.message });
    return { ok: false, error: e.message, seq };
  }
}

export function pendingCount() {
  return loadPending().length;
}
