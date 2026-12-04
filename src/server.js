// BriefAgent server — sells deterministic research briefs behind x402 (HBAR).
// Flow: POST /brief without payment -> 402 -> buyer pays via Blocky402
// facilitator -> middleware verifies -> handler builds the brief -> middleware
// settles -> onAfterSettle writes the SALE to the public HCS ledger topic.
// Testnet only. No LLM, no paid inputs: briefs are built from free public
// on-chain data (Hedera mirror node + CoinGecko public API).
import { createHash } from "node:crypto";
import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import { CONFIG, isConfigured } from "./config.js";
import { buildBrief } from "./brief.js";
import { loadState, pendingCount, writeSale } from "./ledger.js";

const app = express();
app.use(express.json({ limit: "64kb" }));

// ---- payment-header -> pending-brief linking -------------------------------
// The /brief handler runs after verify, before settle. The onAfterSettle hook
// runs after settle and must know which brief was just sold, so the handler
// stashes the brief under sha256(payment tx bytes); the hook recomputes the
// same key from ctx.paymentPayload.
const pendingBriefs = new Map();

function txKeyFromHeader(req) {
  const raw = req.header("payment-signature") || req.header("x-payment") || "";
  try {
    const payload = JSON.parse(Buffer.from(raw, "base64").toString("utf8"));
    const tx = payload?.payload?.transaction || payload?.transaction || raw;
    return createHash("sha256").update(String(tx)).digest("hex");
  } catch {
    return null;
  }
}

function txKeyFromPayload(paymentPayload) {
  try {
    const tx =
      paymentPayload?.payload?.transaction || paymentPayload?.transaction || "";
    if (!tx) return null;
    return createHash("sha256").update(String(tx)).digest("hex");
  } catch {
    return null;
  }
}

function mostRecentPending() {
  let best = null;
  for (const [key, entry] of pendingBriefs) {
    if (!best || entry.at > best.entry.at) best = { key, entry };
  }
  return best;
}

// ---- x402 resource server --------------------------------------------------
let resourceServer = null;
if (isConfigured()) {
  const facilitator = new HTTPFacilitatorClient({ url: CONFIG.facilitatorUrl });
  resourceServer = new x402ResourceServer(facilitator).register(
    "hedera:*",
    new ExactHederaScheme()
  );

  resourceServer.onAfterSettle(async (ctx) => {
    try {
      const settle =
        ctx?.settleResponse ?? ctx?.result ?? ctx?.settleResult ?? ctx ?? {};
      const settleTx = settle?.transaction ?? settle?.txId ?? null;
      const payer = settle?.payer ?? ctx?.payer ?? null;
      const key = txKeyFromPayload(ctx?.paymentPayload);
      let hit = key ? pendingBriefs.get(key) : null;
      if (!hit) {
        const recent = mostRecentPending();
        hit = recent?.entry ?? null;
        if (recent) pendingBriefs.delete(recent.key);
      } else {
        pendingBriefs.delete(key);
      }
      if (!hit) {
        console.error("[settle] no pending brief found for settlement", settleTx);
        return;
      }
      const res = await writeSale({
        buyer: payer || "unknown",
        topic: hit.topic,
        amountTinybars: CONFIG.priceTinybars,
        settleTx: settleTx || "unknown",
        briefHash: hit.briefHash,
      });
      if (!res.ok) console.error("[settle] ledger write failed, queued:", res.error);
    } catch (e) {
      // Never break the payment response because the ledger write failed.
      console.error("[settle] onAfterSettle error (sale still settled):", e.message);
    }
  });

  app.use(
    paymentMiddleware(
      {
        "POST /brief": {
          accepts: {
            scheme: "exact",
            network: "hedera:testnet",
            payTo: CONFIG.accountId,
            price: { amount: CONFIG.priceTinybars, asset: "0.0.0" },
          },
          description: "On-demand research brief (deterministic, on-chain data) — 0.05 HBAR",
        },
      },
      resourceServer
    )
  );
}

// ---- public routes ---------------------------------------------------------
app.get("/", (req, res) => {
  res.json({
    service: "BriefAgent",
    description:
      "A self-paying research agent on Hedera. Sells short deterministic research briefs for 0.05 HBAR via x402, pays its own costs, and publishes every sale and spend to a public HCS ledger.",
    network: "hedera:testnet",
    priceTinybars: CONFIG.priceTinybars,
    priceHbar: CONFIG.priceHbar,
    account: CONFIG.accountId || null,
    ledgerTopic: CONFIG.topicId || null,
    ledgerUrl: CONFIG.topicId
      ? `https://hashscan.io/testnet/topic/${CONFIG.topicId}`
      : null,
    endpoints: {
      brief: "POST /brief {topic}",
      ucp: "GET /.well-known/ucp",
      ledger: "GET /ledger",
      health: "GET /health",
      buyerSnippet: "GET /buy-snippet",
    },
    prize: "ETHGlobal Agentic Markets — Hedera Most Profitable Agent",
    repo: "https://github.com/dwrh90/briefagent",
  });
});

app.get("/health", (req, res) => {
  const state = loadState();
  res.json({
    status: "ok",
    configured: isConfigured(),
    account: CONFIG.accountId || null,
    ledgerTopic: CONFIG.topicId || null,
    priceTinybars: CONFIG.priceTinybars,
    sales: state.sales,
    revenueTinybars: state.revenueTinybars,
    ledgerFeesTinybars: state.ledgerFeesTinybars,
    pendingLedgerWrites: pendingCount(),
    facilitator: CONFIG.facilitatorUrl,
    ts: new Date().toISOString(),
  });
});

app.get("/ledger", (req, res) => {
  const state = loadState();
  res.json({
    topic: state.topicId,
    hashscan: state.topicId ? `https://hashscan.io/testnet/topic/${state.topicId}` : null,
    mirrorNode: state.topicId
      ? `${CONFIG.mirrorNode}/api/v1/topics/${state.topicId}/messages`
      : null,
    sales: state.sales,
    revenueTinybars: state.revenueTinybars,
    revenueHbar: state.revenueTinybars / 100_000_000,
    ledgerFeesTinybars: state.ledgerFeesTinybars,
    profitTinybars: state.revenueTinybars - state.ledgerFeesTinybars,
    seedFunding: state.seedFundingNote,
    seedFundingTinybars: state.seedFundingTinybars,
    pendingLedgerWrites: pendingCount(),
    entries: state.entries,
  });
});

app.get("/.well-known/ucp", (req, res) => {
  const base = CONFIG.publicUrl || `http://localhost:${CONFIG.port}`;
  res.json({
    ucp: { version: "1.0" },
    agent: {
      name: "BriefAgent",
      description:
        "Sells short deterministic research briefs (HBAR market snapshots, Hedera network digests) to other agents for 0.05 HBAR via x402 on Hedera testnet. Pays its own costs and publishes every sale and spend to a public HCS ledger.",
      account: CONFIG.accountId || null,
      network: "hedera:testnet",
      url: base,
      ledgerTopic: CONFIG.topicId || null,
      ledgerUrl: CONFIG.topicId
        ? `https://hashscan.io/testnet/topic/${CONFIG.topicId}`
        : null,
      repo: "https://github.com/dwrh90/briefagent",
    },
    services: [
      {
        id: "research-brief",
        name: "Research Brief",
        description: "On-demand 3–6 bullet research brief, built from free public on-chain data. No LLM.",
        endpoint: `${base}/brief`,
        method: "POST",
        input: { topic: "string — e.g. 'HBAR market snapshot' or 'Hedera network digest'" },
        price: {
          amount: CONFIG.priceTinybars,
          asset: "HBAR",
          assetId: "0.0.0",
          usdApprox: 0.0025,
        },
        payment: {
          protocol: "x402",
          version: 2,
          scheme: "exact",
          network: "hedera:testnet",
          payTo: CONFIG.accountId || null,
          facilitator: CONFIG.facilitatorUrl,
        },
      },
    ],
  });
});

app.get("/buy-snippet", (req, res) => {
  const base = CONFIG.publicUrl || `http://localhost:${CONFIG.port}`;
  res.type("text/plain").send(
    `// Buy a BriefAgent brief in 10 lines (Node 22, testnet)\n` +
      `import { wrapFetchWithPayment } from "@x402/fetch";\n` +
      `import { x402Client } from "@x402/core/client";\n` +
      `import { ExactHederaScheme } from "@x402/hedera/exact/client";\n` +
      `import { createClientHederaSigner, PrivateKey } from "@x402/hedera";\n` +
      `const signer = createClientHederaSigner(process.env.HEDERA_ACCOUNT_ID, PrivateKey.fromStringECDSA(process.env.HEDERA_PRIVATE_KEY), { network: "hedera:testnet" });\n` +
      `const client = new x402Client().register("hedera:*", new ExactHederaScheme(signer))\n` +
      `  .setSpendControls({ allowedAssets: [{ network: "hedera:testnet", asset: "0.0.0", maxAmountPerPayment: "${CONFIG.priceTinybars}" }] });\n` +
      `const fetchWithPayment = wrapFetchWithPayment(fetch, client);\n` +
      `const res = await fetchWithPayment("${base}/brief", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic: "HBAR market snapshot" }) });\n` +
      `console.log(await res.json()); // settlement tx id is in the PAYMENT-RESPONSE header\n`
  );
});

// ---- gated endpoint --------------------------------------------------------
app.post("/brief", async (req, res) => {
  if (!isConfigured()) {
    return res.status(503).json({
      error: "service_not_configured",
      message: "Agent Hedera account is not configured yet (HEDERA_ACCOUNT_ID / HEDERA_PRIVATE_KEY).",
    });
  }
  const topic = String(req.body?.topic || "").trim();
  if (!topic) return res.status(400).json({ error: "topic is required, e.g. {\"topic\": \"HBAR market snapshot\"}" });
  if (topic.length > 200) return res.status(400).json({ error: "topic too long (max 200 chars)" });
  try {
    const { brief, briefHash } = await buildBrief(topic);
    const key = txKeyFromHeader(req);
    if (key) pendingBriefs.set(key, { topic, briefHash, at: Date.now() });
    else pendingBriefs.set(`fallback-${Date.now()}`, { topic, briefHash, at: Date.now() });
    // The payment middleware buffers this response, settles the payment,
    // attaches the PAYMENT-RESPONSE header, then flushes it to the buyer.
    return res.json(brief);
  } catch (e) {
    console.error("[brief] build failed:", e.message);
    return res.status(502).json({ error: "brief_build_failed", message: e.message });
  }
});

app.listen(CONFIG.port, CONFIG.host, () => {
  console.log(`BriefAgent listening on http://${CONFIG.host}:${CONFIG.port}`);
  console.log(`configured=${isConfigured()} account=${CONFIG.accountId || "(unset)"} topic=${CONFIG.topicId || "(unset)"} price=${CONFIG.priceTinybars} tinybars`);
});
