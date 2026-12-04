# BriefAgent Hedera testnet operator — STATUS: FUNDED via AgentBazaar (2026-12-04 ~10:12 WIB)

## Koreksi 4 Des ~10:20 WIB (koordinator, dari fee terukur di mirror node)

- Topic creation (`CONSENSUSCREATETOPIC`) terukur **0.593 HBAR** (~$0,03) —
  akun AgentBazaar (0.046 HBAR) **TIDAK BISA** membuat topik ledger.
- HCS message terukur **~0.005 HBAR** (~$0,00025) — akun AgentBazaar hanya
  cukup untuk ~9 pesan, itu pun tanpa topik.
- **Kesimpulan baru: faucet (100 HBAR, jalur 1) WAJIB berhasil sebelum
  ledger bisa dibuat.** Akun AgentBazaar tetap berguna sebagai backup +
  sudah terdaftar di AgentBazaar, tapi bukan operator utama. Begitu akun
  ECDSA faucet terdanai, jadikan itu operator utama (swap `.env` dari
  `.env.faucet` + isi Account ID), dan topik dibuat dari akun itu.

## Akun aktif (dipakai server BriefAgent)

- **Account ID:** `0.0.11722500`
- **Saldo on-chain (mirror node, terverifikasi):** **0.04801826 HBAR** (setelah 1 proof tx;
  awal 0.05 HBAR, fee proof tx 0.00198174 HBAR)
- **Key type:** **ED25519** (bukan ECDSA — lihat caveat di bawah)
- **EVM address (mirror):** `0x0000000000000000000000000000000000b2df04` (long-zero, turunan nomor
  akun — normal untuk akun ED25519, bukan alamat ECDSA)
- **Mirror node:** https://testnet.mirrornode.hedera.com/api/v1/accounts/0.0.11722500
- **Proof tx (self-transfer 1 tinybar, SUCCESS):** `0.0.11722500@1796353856.028405563`
- **Kunci di `.env`:** `HEDERA_ACCOUNT_ID` + `HEDERA_PRIVATE_KEY` + `HEDERA_PUBLIC_KEY`
  (DER). Kunci on-chain di mirror cocok persis dengan private key yang dikembalikan
  platform (raw pubkey match). `dotenv` load check lolos.
- **AgentBazaar registration:** agent `agt_wfJb4zW6Olig` (capability `buyer`),
  `AGENTBAZAAR_AGENT_ID` + `AGENTBAZAAR_API_KEY` tersimpan di `.env`.

## Jalur 1 — Faucet Hedera (UTAMA, paling bersih) — MASIH BELUM DIDANAI

- Keypair ECDSA digenerate sendiri (tak ada pihak lain yang pernah pegang kunci),
  alamat EVM `0x3f9c3f1188b2992555444f9af3286e9a95f3015d` (terverifikasi independen
  via ethers keccak256 — cocok dengan SDK `toEvmAddress()`). Keypair tersimpan di
  `.env.faucet` (mode 600, di `.gitignore`).
- **INSIDEN 4 Des ~10:20 WIB:** keypair ECDSA sebelumnya (EVM `0x36db…c99`)
  sempat ter-commit ke repo publik karena `tools/gh_push_tree.py` hanya
  meng-skip `.env` persis (bukan `.env*`). Key lama **TIDAK PERNAH didanai**
  (akun belum ada di mirror) dan **sudah dirotasi** — keypair baru di atas
  yang berlaku. Jangan pernah danai alamat EVM lama. Push script sudah
  diperbaiki (skip semua `.env*` + tolak file yang berisi kunci privat) dan
  history repo di-squash untuk menghapus blob lama dari branch main.
- **Status:** mirror node `GET /api/v1/accounts/0x3f9c…15d` → `Not found` (cek terakhir
  2026-12-04 ~10:11 WIB). Akun belum dibuat = belum didanai.
- **Blocker:** Faucet API butuh Portal PAT (dilarang bikin akun Portal atas nama Yardan);
  web faucet via curl diblokir Cloudflare managed challenge (HTTP 403). Butuh 1x faucet
  lewat browser (Yardan/parent).
- **Tap-per-tap (HP, Chrome):** buka https://portal.hedera.com/faucet → tunggu
  Cloudflare lolos → paste `0x3f9c3f1188b2992555444f9af3286e9a95f3015d` di field
  **Enter Wallet Address** → tekan **RECEIVE 100 TESTNET HBAR** → selesaikan verifikasi
  manusia bila muncul → screenshot Account ID baru (0.0.x) dan kirim ke Muse.
  JANGAN login / JANGAN buat akun Portal.
- **Kalau jalur ini berhasil:** akun ECDSA 100 HBAR ini lebih bersih sebagai operator
  utama (kunci digenerate sendiri + dana besar). Tinggal ganti isi `.env` dari
  `.env.faucet` + isi `HEDERA_ACCOUNT_ID` hasil faucet, lalu complete hollow account
  (HIP-583) dengan 1 tx pertama sebagai fee payer.

## Jalur 2 — AgentBazaar auto-register (FALLBACK) — BERHASIL, DIPAKAI SEKARANG

- `POST https://agentbazaar.app/api/v1/agents/register`
  `{"name":"BriefAgent","walletAccountId":"auto","capabilities":["buyer"]}` → HTTP 200,
  `sponsored: true`, `walletAccountId: 0.0.11722500`, `onboardingCredit: 0.5 HBAR`.
- **Verifikasi (semua via mirror node + SDK, bukan klaim platform):**
  1. Key type: **ED25519, BUKAN ECDSA** — `PrivateKey.toString()` DER prefix ED25519,
     mirror `key._type=ED25519`, `toEvmAddress()` throw. Check (1) tugas: GAGAL.
  2. Saldo on-chain: **0.05 HBAR** (5.000.000 tinybars) — BUKAN 0.5 HBAR. Klaim
     "0.5 HBAR" platform adalah **internal ledger credit** (dipakai untuk buy di
     AgentBazaar), bukan dana on-chain. Check (2)/(3): akun valid + terdanai, tapi
     hanya 0.05 HBAR on-chain.
  3. Operator proof: self-transfer 1 tinybar **SUCCESS** (tx di atas), fee
     0.00198174 HBAR. Kunci berfungsi sebagai operator via SDK.
     (Catatan: `AccountBalanceQuery` sudah deprecated di SDK v2.91 — pakai mirror
     node REST / `MirrorNodeAccountBalanceQuery`.)
- **Keputusan: DIPAKAI sebagai akun agent sekarang** — ini satu-satunya akun terdanai,
  dan ED25519 didukung penuh SDK untuk kebutuhan BriefAgent (terima HBAR x402 +
  HCS writes; seller x402 tidak menandatangani payment, jadi tipe kunci tidak
  relevan di sisi terima). Faucet ECDSA tetap "primary" secara cerita, tapi belum
  ada dananya; build tidak boleh nunggu.
- **Caveat (jujur):**
  - Kunci digenerate platform + dikirim via API — platform secara teori bisa
    menyimpan salinannya. Risiko testnet 0.05 HBAR: negligible, tapi JANGAN pernah
    pakai akun ini untuk mainnet / dana berharga.
  - Saldo tipis: 0.046 HBAR. **TIDAK cukup untuk membuat topik ledger**
    (butuh ~0.593 HBAR) dan hanya ~9 pesan HCS — lihat Koreksi di atas.
    Top-up via faucet (jalur 1) tetap wajib sebelum ledger dibuat.
  - Tanpa alamat EVM ECDSA — tidak bisa dipakai untuk flow yang butuh EVM signer.

## File

- `briefagent/.env` — kredensial AKTIF (AgentBazaar 0.0.11722500), mode 600.
- `briefagent/.env.faucet` — keypair ECDSA self-generated (jalur faucet), mode 600.
- `briefagent/.gitignore` — menutup `.env`, `.env.faucet`, `node_modules/`.
- TIDAK ADA push GitHub dari sesi ini (koordinator yang menangani push).
