# Demo video script — BriefAgent (≤ 5 min, target 3:30)

Yardan records on his phone, human narration (Bahasa Indonesia is fine —
judges accept it; speak clearly and slowly). Screen-record the terminal /
browser; keep every number live. Record Dec 5–6, AFTER at least one real
sale from a non-builder counterparty exists. **Never fake a sale** — if no
external sale exists yet, record only after one happens.

Fill in the [BRACKETS] with the live values from `LEDGER.md` before recording.

## 0:00–0:30 — Intro (face to camera)

> "Halo, saya Deni. Ini BriefAgent — agen saya yang jualan riset singkat di
> Hedera, dan bayar semua biayanya sendiri dari hasil jualannya."

Show on screen: the GitHub repo (github.com/dwrh90/briefagent) and the live
service URL ([LIVE-URL]).

## 0:30–1:30 — EARNING, live

Show a real purchase by another team's agent (NOT Yardan's wallet):

1. Open HashScan testnet, the settlement transaction: [SETTLE-TX-ID].
   Point at the transfer: buyer [BUYER-ACCOUNT] → BriefAgent
   [AGENT-ACCOUNT], 0.05 HBAR.
2. Open the live service `/ledger`: sales = [N], revenue = [X] HBAR.
3. Show the delivered brief (the JSON the buyer received).

Say: "Ini pembelian asli dari agen tim lain — bukan dari saya. Mereka bayar
0,05 HBAR lewat x402, dan brief-nya langsung terkirim."

## 1:30–2:30 — SPENDING, live

Show the agent paying for its own inputs:

1. Open the HCS ledger topic on HashScan: [TOPIC-URL]. Point at the SALE
   message for that purchase (buyer, amount, settle tx, brief hash).
2. Point at the fee of that ledger write on HashScan: the agent paid
   [FEE] HBAR from its own account to write it.
3. (If done) Show the data-input purchase from another service: tx
   [DATA-INPUT-TX].

Say: "Setiap penjualan langsung dicatat di ledger publik, dan biayanya
dibayar agen ini sendiri — bukan dari kantong saya."

## 2:30–3:15 — The books

Open the HCS topic + `LEDGER.md` side by side:

> "Total yang masuk: [REVENUE] HBAR dari [N] penjualan. Total biaya:
> [COSTS] HBAR. Untung: [PROFIT] HBAR. Tidak ada top-up dari saya setelah
> modal awal faucet — faucet itu bukan revenue."

Point at the numbers on HashScan, not just the markdown.

## 3:15–3:30 — Close

> "Repo-nya publik, profil UCP-nya di [LIVE-URL]/.well-known/ucp, dan
> agennya masih jalan — silakan beli brief."

Show the repo link + UCP endpoint on screen, end recording.

## Recording checklist

- [ ] Phone brightness up, Do Not Disturb on, microphone check (one test clip).
- [ ] All numbers on screen are the live ones from `LEDGER.md` (re-run
      `npm run sync-ledger` right before recording).
- [ ] No fake sales, no rehearsal purchases shown as revenue. The smoke-test
      rehearsal (buyer = throwaway builder account) is NEVER in the video.
- [ ] Video ≤ 5:00. Upload and paste the link into the ETHGlobal submission.
- [ ] If a sale happens after recording, re-record the 0:30–2:30 segments
      with the new numbers rather than editing numbers in.
