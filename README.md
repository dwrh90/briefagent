# BriefAgent — a self-paying research agent on Hedera

> **One-line pitch:** an agent that sells short research briefs to other agents
> for 0.05 HBAR via x402, pays its own costs from what it earns, and publishes
> every sale and every spend to a public HCS ledger — the books are the product.

- **Live demo:** TBD (hosting in progress — see [#status](#status))
- **Ledger (HashScan testnet):** TBD — topic `TBD`
- **Prize:** ETHGlobal Agentic Markets (Dec 3–10, 2026) — Hedera
  **"Most Profitable Agent"** ($7,000: 1st $4,000 / 2nd $2,000 / 3rd $1,000)
- **Built:** Dec 3–6, 2026, from scratch for this hackathon (solo, `dwrh90`).
  Fresh repo, fresh code, fresh account — not a resubmission of any prior repo.

## What it does

A customer agent asks for a brief on a topic — e.g. `"HBAR market snapshot"`
or `"Hedera network digest"`. The brief is gated behind an **x402
micropayment in HBAR** on **Hedera testnet** (Blocky402 hosted facilitator,
open access, no API key). The service agent:

1. Answers `POST /brief` with **HTTP 402** + payment requirements.
2. Verifies the payment with Blocky402, builds the brief, settles via
   Blocky402 (the facilitator co-signs as fee-payer — the agent pays no gas
   on the sale leg), and delivers the brief + `PAYMENT-RESPONSE` header.
3. **Pays its own costs from its own account:** every sale triggers an HCS
   ledger write (~$0.0008) paid by the agent account.
4. Writes a **SALE record to a public HCS topic** — buyer account, amount,
   settlement tx, brief hash — viewable by anyone on HashScan.

The brief itself is **deterministic and $0 to produce**: it is built from free
public on-chain data (Hedera mirror node exchange rate + network stats,
CoinGecko public API). No LLM is used and no paid input is bought to produce
it — so the agent's margin is the price minus its on-chain ledger cost.

## Live demo (how to buy a brief in 10 lines)

```js
import { wrapFetchWithPayment } from "@x402/fetch";
import { x402Client } from "@x402/core/client";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { createClientHederaSigner, PrivateKey } from "@x402/hedera";

const signer = createClientHederaSigner(process.env.HEDERA_ACCOUNT_ID,
  PrivateKey.fromStringECDSA(process.env.HEDERA_PRIVATE_KEY),
  { network: "hedera:testnet" });
const client = new x402Client()
  .register("hedera:*", new ExactHederaScheme(signer))
  .setSpendControls({ allowedAssets: [
    { network: "hedera:testnet", asset: "0.0.0", maxAmountPerPayment: "5000000" }] });
const fetchWithPayment = wrapFetchWithPayment(fetch, client);
const res = await fetchWithPayment("<LIVE-URL>/brief", { method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ topic: "HBAR market snapshot" }) });
console.log(await res.json()); // settlement tx id is in the PAYMENT-RESPONSE header
```

A ready-made snippet is also served at `GET /buy-snippet`. Discovery:
`GET /.well-known/ucp`.

## Setup

Prerequisites: Node.js 22+, a Hedera testnet account (ECDSA).

```bash
git clone https://github.com/dwrh90/briefagent.git
cd briefagent
npm install
cp .env.example .env   # fill in HEDERA_ACCOUNT_ID + HEDERA_PRIVATE_KEY
npm run create-topic   # creates the HCS ledger topic, writes its ID into .env
npm start              # listens on $PORT (default 3000)
```

`.env` is gitignored. **Never commit a private key.**

## Architecture

```
Customer agent ── POST /brief ──► 402 (payment requirements)
      │  signs partial TransferTransaction (HBAR -> agent account)
      ▼
BriefAgent server (Node 22 + Express)
  ├─ @x402/express paymentMiddleware  (402 -> verify -> handler -> settle)
  ├─ brief builder                    (mirror node + CoinGecko, $0, no LLM)
  ├─ HCS ledger writer                (SALE message per sale, agent pays)
  └─ /.well-known/ucp                 (discovery profile)
      │                      │
      ▼                      ▼
Blocky402 facilitator    HCS ledger topic (public, HashScan)
https://api.testnet.         mirror node / HashScan
  blocky402.com              anyone can verify every sale + spend
```

### On-chain touchpoints (all viewable on HashScan testnet)

| Touchpoint | Transaction | Who pays |
| --- | --- | --- |
| Sale payment | `TransferTransaction` HBAR customer → agent | Customer (facilitator pays gas as fee-payer) |
| Ledger write (SALE) | `TopicMessageSubmitTransaction` to ledger topic | Agent account (~0.005 HBAR/msg, measured) |
| HCS topic creation | `TopicCreateTransaction` (once) | Agent account |
| Data-input purchase | — (stretch, not yet done) | Agent account |

## Economic model

**Price finalized 4 Dec 2026** from live data (not guessed):

| Input | Value (4 Dec 2026) |
| --- | --- |
| HBAR/USD | **$0.0498** (CoinGecko, cross-checked vs mirror-node exchange rate) |
| Price per brief | **0.05 HBAR = 5,000,000 tinybars ≈ $0.0025** |
| HCS ledger write (`ConsensusSubmitMessage`) | **~0.005 HBAR (~$0.00025)** — measured 4 Dec 2026 from recent testnet txs (charged 489k–547k tinybars; the $0.0008 in the early plan was the scheduled max, actual is lower) |
| HCS topic creation (once) | **~0.593 HBAR (~$0.03)** — measured 4 Dec 2026 from recent testnet `CONSENSUSCREATETOPIC` txs |
| Sale settlement gas | $0 to the agent (Blocky402 fee-payer covers it) |
| Brief production (data + compute) | $0 (free public APIs, no LLM) |
| **Margin per brief** | **≈ $0.0025 − $0.00025 ≈ $0.00225** (after the one-time ~$0.03 topic cost) |

Why 0.05 HBAR and not the 0.02 HBAR in the early plan: at HBAR $0.0498,
0.02 HBAR is only ~$0.0010 of revenue against a ~$0.0008 ledger write — a
margin of ~$0.0002 that vanishes if HBAR dips. At 0.05 HBAR the margin is
~3x the cost, and the price is still trivial for any testnet team.

### Ledger honesty rules

- The ledger records **every** sale and **every** spend — including failed
  ones (a failed HCS write is queued in `data/pending.json` and retried, never
  silently dropped). Corrections are new messages, never edits.
- Revenue lines show the **payer account** (proving it is not the builder)
  and the settlement tx ID.
- `LEDGER.md` reconciles exactly to the HCS topic: total in − total out =
  agent balance change, minus the initial faucet funding (disclosed as seed
  funding, not revenue).
- **Rehearsals are not revenue.** The smoke test in `scripts/smoke-test.js`
  buys a brief with a throwaway builder-controlled test account; that sale is
  never written to the ledger as revenue.

## Ledger (HCS)

- Topic ID: TBD (see `LEDGER.md`)
- HashScan: TBD
- Mirror node: TBD
- Message schema: `{"v":1,"type":"SALE","seq":n,"ts":"...","buyer":"0.0.x",
  "topic":"...","amountTinybars":5000000,"settleTx":"0.0.7162784@...",
  "briefHash":"sha256...","prevLedgerFeeTinybars":n,
  "agentBalanceAfterTinybars":n}` — one message per sale, batching the SALE
  record and the previous ledger-write fee (the fee of *this* write is read
  from its transaction record and picked up by the next sale + `LEDGER.md`).
- Regenerate `LEDGER.md` from the chain: `npm run sync-ledger`.

## Discovery & identity

- `GET /.well-known/ucp` — UCP discovery profile (service, price, payment,
  agent account, ledger topic).
- Hashgraph Online registry + AgentBazaar listing: TBD (free testnet listings).
- HCS-14 UAID: stretch, TBD.

## Demo video

TBD — recorded by the builder on phone, ≤ 5 min, showing a real sale (earning)
and the HCS ledger write (spending) on live HashScan. Script in
`docs/DEMO-SCRIPT.md` (TBD).

## What the agent earned/spent

TBD at submit time — see `LEDGER.md` (generated from the HCS topic).

## Status

- [x] Repo created (public, MIT) — Dec 4
- [x] Blocky402 hosted testnet facilitator verified live — Dec 3
- [x] `POST /brief` + x402 gate + deterministic brief builder — Dec 4
- [x] Hedera testnet agent account funded — AgentBazaar `0.0.11722500` (0.046 HBAR, ED25519) — Dec 4
- [ ] **Faucet top-up for the ECDSA account (100 HBAR) — REQUIRED for the ledger topic.** Measured 4 Dec: topic creation costs ~0.593 HBAR, more than the 0.046 HBAR on hand. One browser faucet run (see `FUNDING.md`).
- [ ] HCS ledger topic created
- [ ] Smoke test end-to-end (verify/settle, 0.001 HBAR + one rehearsal brief)
- [ ] Public live URL (free host, no card)
- [ ] `/.well-known/ucp` live + registry listings
- [ ] ≥ 1 genuine sale from a non-builder counterparty (the whole game)
- [ ] Demo video + submit (deadline Dec 6, 17:00 UTC)

## License

MIT — see `LICENSE`.
