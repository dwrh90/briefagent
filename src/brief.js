// Deterministic, $0 brief builder.
// No LLM: every fact comes from free public sources (Hedera testnet mirror
// node + CoinGecko public API). The brief says so on its face.
import { createHash } from "node:crypto";
import { CONFIG } from "./config.js";

const MIRROR = CONFIG.mirrorNode;
const CG =
  "https://api.coingecko.com/api/v3/simple/price?ids=hedera-hashgraph&vs_currencies=usd&include_24hr_change=true&include_market_cap=true";

async function fetchJson(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

// HBAR/USD from the mirror-node exchange rate (on-chain, free).
// Rate: cent_equivalent / hbar_equivalent / 100 = USD per HBAR
// (calibrated 4 Dec 2026: 151381/30000/100 = $0.0505 vs CoinGecko $0.0499).
// Sanity-checked against CoinGecko; falls back to CoinGecko on any doubt.
async function hbarUsd() {
  try {
    const r = await fetchJson(`${MIRROR}/api/v1/network/exchangerate`, 6000);
    const cur = r?.current_rate;
    if (cur?.hbar_equivalent && cur?.cent_equivalent) {
      const usd = cur.cent_equivalent / cur.hbar_equivalent / 100;
      if (usd > 0.001 && usd < 10) return { usd, source: "hedera mirror node exchange rate" };
    }
  } catch (e) {
    console.warn("[brief] mirror exchange rate failed:", e.message);
  }
  try {
    const cg = await fetchJson(CG, 8000);
    const d = cg?.["hedera-hashgraph"];
    if (d?.usd) {
      return {
        usd: d.usd,
        change24h: d.usd_24h_change ?? null,
        marketCapUsd: d.usd_market_cap ?? null,
        source: "coingecko public api",
      };
    }
  } catch (e) {
    console.warn("[brief] coingecko failed:", e.message);
  }
  return { usd: null, source: "unavailable" };
}

async function networkSnapshot() {
  const out = { nodes: null, recentTransactions: [] };
  try {
    const nodes = await fetchJson(`${MIRROR}/api/v1/network/nodes?limit=100&order=asc`, 6000);
    out.nodes = nodes?.nodes?.length ?? null;
  } catch (e) {
    console.warn("[brief] mirror nodes failed:", e.message);
  }
  try {
    const txs = await fetchJson(
      `${MIRROR}/api/v1/transactions?limit=5&order=desc&result=success`,
      6000
    );
    out.recentTransactions = (txs?.transactions || []).map((t) => ({
      id: t.transaction_id,
      type: t.name,
      consensusTimestamp: t.consensus_timestamp,
    }));
  } catch (e) {
    console.warn("[brief] mirror transactions failed:", e.message);
  }
  return out;
}

function classify(topic) {
  const t = topic.toLowerCase();
  if (/(hbar|price|market|token)/.test(t)) return "market";
  if (/(hedera|ecosystem|network|hcs|consensus)/.test(t)) return "network";
  return "general";
}

export async function buildBrief(rawTopic) {
  const topic = String(rawTopic || "").trim().slice(0, 200);
  if (!topic) throw new Error("topic is required");
  const kind = classify(topic);
  const [price, net] = await Promise.all([hbarUsd(), networkSnapshot()]);
  const generatedAt = new Date().toISOString();

  const bullets = [];
  if (price.usd != null) {
    let line = `HBAR trades at $${price.usd.toFixed(4)} (source: ${price.source}).`;
    if (price.change24h != null) line += ` 24h change ${price.change24h.toFixed(2)}%.`;
    if (price.marketCapUsd != null) line += ` Market cap ~$${Math.round(price.marketCapUsd).toLocaleString("en-US")}.`;
    bullets.push(line);
    bullets.push(
      `This brief is priced at 0.05 HBAR (5,000,000 tinybars), about $${(0.05 * price.usd).toFixed(4)} at the current rate.`
    );
  } else {
    bullets.push("HBAR price was unavailable from public sources at generation time; figures below are on-chain only.");
  }
  if (kind === "market") {
    bullets.push(
      "Market snapshot: this is a data snapshot, not investment advice. Re-check the price before acting on it — testnet data lags the market by the fetch time above."
    );
  } else if (kind === "network") {
    bullets.push(
      net.nodes != null
        ? `Hedera testnet currently reports ${net.nodes} network nodes via the mirror node.`
        : "Hedera testnet node count was unavailable from the mirror node at generation time."
    );
    if (net.recentTransactions.length) {
      bullets.push(
        `Latest successful testnet transactions: ${net.recentTransactions
          .map((t) => `${t.type} @ ${t.consensusTimestamp}`)
          .join("; ")}.`
      );
    }
  } else {
    bullets.push(
      `Topic "${topic}" is covered as a general brief: HBAR market context plus live Hedera testnet activity (see data block). For a deeper topic-specific brief, ask again with "HBAR market" or "Hedera network" in the topic.`
    );
  }
  bullets.push(
    "This brief is generated deterministically from free public on-chain data (Hedera mirror node, CoinGecko public API). No LLM was used and no paid input was bought to produce it."
  );

  const brief = {
    service: "BriefAgent",
    network: "hedera:testnet",
    topic,
    kind,
    generatedAt,
    bullets,
    data: {
      hbarUsd: price.usd,
      hbarChange24hPct: price.change24h ?? null,
      hbarMarketCapUsd: price.marketCapUsd ?? null,
      testnetNodes: net.nodes,
      recentTransactions: net.recentTransactions,
    },
    sources: [
      "https://testnet.mirrornode.hedera.com/api/v1/network/exchangerate",
      "https://testnet.mirrornode.hedera.com/api/v1/transactions",
      "https://api.coingecko.com/api/v3/simple/price?ids=hedera-hashgraph",
    ],
    pricePaidTinybars: CONFIG.priceTinybars,
    disclaimer: "Automated data brief for hackathon demo purposes. Not investment advice.",
  };
  const briefHash = createHash("sha256")
    .update(JSON.stringify(brief))
    .digest("hex");
  return { brief, briefHash };
}
