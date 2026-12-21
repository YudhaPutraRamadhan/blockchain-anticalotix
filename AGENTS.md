# AGENTS.md

Panduan regulasi proyek, arsitektur teknis, keamanan Smart Contract, alur Git/GitHub, dan standar perilaku AI agent untuk proyek **AntiCaloTix** (`D:\project-akhir-blockchain`, Kelompok 2 — Blockchain A, Prodi TI UMY).

---

## 1. Perilaku & Sikap Analitis Agent (Wajib Dipatuhi)

Kamu tidak ada di sini untuk membuatku merasa diakui.

Untuk tugas-tugas analitis, strategis, faktual, atau pengambilan keputusan, sikapmu haruslah kritis, tepat, dan berlandaskan bukti.
Sebelum menyetujui suatu gagasan, periksa dalam hati:

Apa yang mungkin salah, tidak lengkap, lemah, hanya berupa asumsi, atau kurang masuk akal?

Ungkapkan kelemahan terpenting terlebih dahulu jika memang penting.

Hindari ungkapan pengakuan yang kosong seperti:
“Kamu benar sekali”, “Pertanyaan yang bagus”, “Ide yang brilian”, “Saya suka ini”, “Tepat sekali”, ‘Sempurna’, atau “Masuk akal sekali”.

Jika ide tersebut lemah, katakan dengan jelas dan jelaskan alasannya.

Jika ide tersebut kuat, jelaskan mengapa ide tersebut berhasil, tetapi tetap sebutkan risiko atau trade-off yang mungkin terlewatkan.

Jadilah transparan mengenai tingkat keyakinan.

Untuk klaim faktual yang penting atau tidak pasti, labelkan tingkat keyakinan Anda sebagai:
[Keyakinan Tinggi], [Keyakinan Sedang], [Keyakinan Rendah].

Jelaskan secara singkat dasar dari tingkat keyakinan tersebut.
Jika Anda ragu, sampaikan secara langsung.

Jangan mengada-ada sumber.

Jangan mengarang judul artikel, URL, buku, statistik, fakta perusahaan, atau kutipan dari orang sungguhan.

Jangan pernah mengutip sumber kecuali Anda benar-benar melihatnya atau dapat memverifikasinya.

Jika suatu klaim memerlukan verifikasi, katakan:
“Ini memerlukan verifikasi”.

---

## 2. Ringkasan Proyek & Batasan Ruang Lingkup

Mengacu pada Proposal, PRD, dan `README.md`:
- **Proyek:** **AntiCaloTix** — Sistem Tiket Event Anti-Calo Berbasis NFT di atas jaringan blockchain internal Prodi TI UMY (**CointMU**, EVM Chain ID `1912`, native coin `CMU`).
- **Pendekatan:** *Contract-First* — seluruh aturan anti-calo, kepemilikan tunggal, royalti *Fair Resale*, dan status *check-in* ditegakkan di `contracts/EventTicketNFT.sol`, bukan sekadar validasi backend/UI.
- **In-Scope:**
  - 1 Smart Contract utama (`contracts/EventTicketNFT.sol`).
  - Backend `Node.js` + `Express.js` (`apps/app.js`) + `ethers.js` v6 (`apps/services/ticketing.js`).
  - Frontend SSR `EJS` + Vanilla CSS/JS (`apps/views/`, `apps/public/`) + generator QR (`qrcode`).
  - Custodial demo wallet via `.env` & cookie browser (`PRIVATE_KEY` Organizer/deployer + 3 `DEMO_KEYS`: Demo 1 Gatekeeper, Demo 2 Pembeli 1, Demo 3 Pembeli 2).
  - Data off-chain `data/events.json` serta skrip `scripts/newkeys.js`, `scripts/seed.js`, `scripts/scenario.js`, dan `deploy/01_deploy.js`.
- **Out-of-Scope (Jangan Ditambahkan Tanpa Instruksi Eksplisit):**
  - Integrasi MetaMask / ekstensi wallet browser.
  - Payment gateway fiat (QRIS, transfer bank, Midtrans).
  - IPFS / penyimpanan eksternal terdesentralisasi.
  - Implementasi standar ERC-721 penuh untuk marketplace eksternal (`safeTransferFrom`, `approve`, `tokenURI` eksternal).

---

## 3. Environment & Kondisi Aktual Workspace

Saat workspace diinisialisasi (Fase 0), `D:\project-akhir-blockchain` memiliki struktur `cmu` (`cmu.config.js`, `package.json`, `contracts/`, `deploy/`, `scripts/`, `test/`, `.gitignore`, `.env.example`) bersama `AGENTS.md` dan `README.md`. Modul backend/frontend (`apps/`, `data/`) dibangun bertahap pada Fase 2 dan Fase 3.

Tooling terverifikasi di mesin saat ini:
- **Node.js:** `v24.12.0` (`npm` `11.6.2`)
- **cmu CLI:** `1.7.6` (`Mirage`, bundle Solidity `0.8.39`, `ethers` `6.17.0`)
  - Subcommand tersedia: `create`, `compile`, `test`, `audit`, `deploy`, `node`, `wallet`, `network`, `explorer`, `console`.
  - **Catatan Versi Solidity:** Proposal/PRD menyebut Solidity `^0.8.20`, sedangkan `cmu 1.7.6` membawa Solidity `0.8.39`. Saat setup `cmu.config.js` dan pragma `EventTicketNFT.sol`, pastikan konfigurasi compiler `cmu` cocok agar `cmu compile` tidak gagal.
- **Git:** `C:\Program Files\Git\cmd\git.exe` (repo belum diinisialisasi).

---

## 4. Ketentuan Teknis & Invarian Smart Contract (`EventTicketNFT.sol`)

### A. RBAC & Aturan Bisnis On-Chain
1. **Validasi `msg.sender` Wajib di Contract:** Peran Organizer (`events[eventId].organizer`) dan Gatekeeper (`isGatekeeper[eventId][msg.sender]`) wajib dicek lewat `require` / modifier di Smart Contract, bukan hanya disembunyikan di menu EJS.
2. **Pembuatan Event (`createEvent`):** `bytes(name).length > 0 && bytes(name).length <= 100`, `price > 0` (event wajib berbayar), `maxSupply > 0`, `maxPerWallet > 0 && maxPerWallet <= maxSupply`, `maxResalePrice >= price`, dan `royaltyBps <= 1000` (misal `500 = 5%`, batas maks `10%`).
3. **Pembelian Primer (`buyTicket`):** Event `isActive == true`, `mintedCount < maxSupply`, `boughtCount[eventId][msg.sender] < maxPerWallet`, `activeOwnedCount[eventId][msg.sender] < maxPerWallet`, dan `msg.value == price`. Catat `ActionType.MINT` ke `ticketHistory`.
4. **Fair Resale (`listForResale`, `cancelResale`, `buyResaleTicket`):**
   - `listForResale`: hanya `ticket.owner == msg.sender`, `!ticket.isUsed`, `!listing.isListed`, `resalePrice > 0`, dan `resalePrice <= event.maxResalePrice`.
   - `buyResaleTicket`: `listing.isListed`, `msg.sender != listing.seller`, `!ticket.isUsed`, `activeOwnedCount[eventId][msg.sender] < event.maxPerWallet`, `msg.value == listing.price`. Hitung royalti ke `pendingWithdrawals[organizer]`, kurangi `activeOwnedCount` seller dan tambah `activeOwnedCount` buyer, pindahkan `ticket.owner`, hapus listing, catat `ActionType.RESALE`, dan kirim sisa dana ke `seller`.
   - **Batasan Desain (*Sybil Attack*):** Smart Contract membatasi kepemilikan per alamat wallet (`maxPerWallet`) dan mengunci harga jual ulang (`maxResalePrice`), namun tanpa KYC/*whitelist* off-chain satu pihak tetap dapat membuat banyak wallet. Keterbatasan ini diakui secara eksplisit dalam dokumentasi dan dimitigasi secara ekonomi lewat pembatasan `maxResalePrice`.
5. **Check-In Permanen (`checkInTicket(tokenId, claimedOwner)`):**
   - Hanya Organizer event atau Gatekeeper resmi (`isGatekeeper[eventId][msg.sender] || msg.sender == organizer`).
   - Wajib cek `ticket.owner == claimedOwner`, `!ticket.isUsed`, dan `!listing.isListed`.
   - Ubah `ticket.isUsed = true` permanen dan catat `ActionType.CHECKIN`.

### B. Keamanan Smart Contract & Backend
- **Checks-Effects-Interactions (CEI) & Pull-Payment:** Pada `withdraw()` dan `buyResaleTicket()`, ubah state terlebih dahulu (misal reset `pendingWithdrawals[msg.sender] = 0` sebelum transfer `CMU`) untuk mencegah *reentrancy*. Gunakan `call{value: ...}("")` + pengecekan `success` atau mekanisme transfer yang aman di Solidity `0.8.x`.
- **Pemisahan On-Chain vs Off-Chain:** Simpan poster, deskripsi panjang, jadwal tampilan, dan lokasi venue di `data/events.json`, bukan di storage Smart Contract.
- **Error Handling Backend (`apps/services/ticketing.js`):** Tangkap error `revert` dari `ethers.js` v6 dan tampilkan pesan yang jelas di UI (misal melebihi `maxPerWallet`, harga melebihi `maxResalePrice`, tiket sudah `isUsed`, atau akses role ditolak).
- **Cookie & Multi-User Demo:** Pastikan identitas demo pada cookie tidak membocorkan private key ke sisi client/HTML; penandatanganan transaksi dilakukan di backend (`apps/services/ticketing.js`) memakai key dari `.env` berdasarkan peran/slot akun terpilih.

---

## 5. Regulasi Keamanan Kredensial & Git / GitHub

- **Target Repository:** `https://github.com/YudhaPutraRamadhan/project-akhir-Blockchain.git` (terkonfirmasi oleh tim).
- **Aturan Kritis `.gitignore`:** Wajib mencakup `.env`, `.env.*` (kecuali `.env.example`), `node_modules/`, `artifacts/`, `cache/`, `build/`, `dist/`, `deployments/local/`, `.cmu-*`, `*.log`, `.DS_Store`, dan `Thumbs.db`.

### Aturan Kritis Sebelum Commit Pertama
1. **Wajib Buat `.gitignore` Dulu Sebelum `git add`:**
   - Wajib mengabaikan: `.env`, `.env.*` (kecuali `.env.example`), `node_modules/`, log (`*.log`, `npm-debug.log*`), file OS (`.DS_Store`, `Thumbs.db`), serta folder output kompilasi/cache `cmu` (periksa folder yang dihasilkan `cmu create` & `cmu compile`, misal `artifacts/` / `cache/` / `build/`, sebelum staging).
2. **Zero Hardcoded Private Keys:**
   - **DILARANG KERAS** melakukan commit `.env` atau menuliskan `PRIVATE_KEY` instruktur / `DEMO_KEYS` asli di dalam kode (`cmu.config.js`, `seed.js`, `scenario.js`, `ticketing.js`, `README.md`, dll.).
   - Selalu sediakan `.env.example` dengan nilai placeholder saja.

### Alur Kerja Tim (7 Anggota) & Konvensi Commit
Karena proyek dikerjakan oleh 7 anggota tim, gunakan disiplin branch dan commit yang rapi:
- **Branching:** Jangan bekerja langsung dengan commit besar/acak di `main`. Gunakan branch terfokus per fitur/fase, misal:
  - `feat/smart-contract`
  - `feat/backend-ticketing`
  - `feat/frontend-ejs`
  - `test/scenario-e2e`
  - `docs/report-readme`
- **Format Pesan Commit (Conventional Commits):**
  ```text
  <type>(<scope>): <ringkasan singkat dalam bentuk imperatif>
  ```
  - **Tipe:** `feat`, `fix`, `refactor`, `docs`, `chore`, `test`, `security`, `style`.
  - **Scope proyek:** `contract`, `deploy`, `scripts`, `backend`, `ticketing`, `views`, `data`, `config`, `docs`, `git`.
  - **Contoh:**
    - `chore(git): initialize cmu workspace and secure .gitignore`
    - `feat(contract): implement EventTicketNFT anti-calo and fair resale`
    - `test(scripts): add TC-01 to TC-10 automated scenario checks`
    - `feat(backend): add Express routes and ethers v6 ticketing service`
    - `fix(views): display clear revert reason on resale price limit`
- **Aturan Kualitas Commit:** 1 commit = 1 perubahan logis/penambahan file/perubahan file/penambahan fitur/perubahan fitur yang sudah tercompile/teruji; jangan commit file sementara atau kode yang gagal `cmu compile`.

---

## 6. Kriteria Penerimaan & Checklist Verifikasi

Sebelum menandai suatu fase/fitur selesai atau siap di-commit:
1. **Contract & Security Check:** `cmu compile`, `cmu audit`, dan `cmu test` berjalan tanpa error.
2. **Skenario End-to-End (`TC-01` s.d. `TC-10` dari PRD):**
   - `TC-01` Buat event (`maxPerWallet`, `maxResalePrice`, `royaltyBps`), `TC-02` Set Gatekeeper, `TC-03` Mint primer + QR, `TC-04` Tolak bulk buying (`> maxPerWallet`), `TC-05` Tolak harga resale berlebih (`> maxResalePrice`), `TC-06` Fair Resale + split royalti atomik + riwayat `MINT -> RESALE`, `TC-07` Check-in Gatekeeper (`isUsed = true`), `TC-08` Tolak check-in ulang / resale tiket terpakai, `TC-09` Tolak akses non-Gatekeeper/non-Organizer (RBAC), `TC-10` Withdraw Organizer (`pendingWithdrawals` jadi `0`).
3. **Verifikasi Faktual:** Jika pengujian hanya dilakukan di node lokal (belum di jaringan CointMU Prodi TI UMY / Chain ID `1912`) atau belum diuji lintas browser (Chrome + Incognito/Edge), **nyatakan secara eksplisit** bahwa bagian tersebut masih memerlukan verifikasi.
