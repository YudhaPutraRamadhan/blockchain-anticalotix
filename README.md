# AntiCaloTix — Sistem Tiket Event Anti-Calo Berbasis NFT

**AntiCaloTix** adalah aplikasi web terdesentralisasi (dApp) untuk penjualan, jual ulang resmi (*Fair Resale*), dan verifikasi *check-in* tiket event berbasis **NFT** pada jaringan blockchain **CointMU** (EVM Chain ID `1912`, koin native `CMU`). Seluruh aturan anti-calo, pembagian royalti otomatis, serta penguncian status pemakaian tiket ditegakkan langsung oleh Smart Contract [`contracts/EventTicketNFT.sol`](contracts/EventTicketNFT.sol), bukan sekadar validasi di tampilan web.

---

## Latar Belakang Masalah & Peran Blockchain

Sistem tiket konvensional (PDF atau QR statis) rentan terhadap penimbunan oleh calo (*bulk buying*), permainan harga jual ulang (*price gouging*), dan penggandaan tiket.

### Apa yang Ditegakkan Blockchain pada AntiCaloTix?
1. **Batas Kepemilikan per Wallet (`maxPerWallet`):** Pembelian primer mengecek `boughtCount` (mencegah pola beli-jual-beli terus) dan `activeOwnedCount`, sementara pembelian di pasar sekunder juga mengecek `activeOwnedCount`.
2. **Batas Harga Jual Ulang (`maxResalePrice`):** Pemilik tiket tidak dapat memasang harga jual ulang melebihi batas yang ditentukan Organizer.
3. **Pembayaran Atomik & Royalti Otomatis:** Saat tiket terjual di *Fair Resale*, hak milik berpindah, royalti otomatis masuk ke `pendingWithdrawals[organizer]`, dan sisa pembayaran dikirim ke penjual dalam satu transaksi atomik (pola *Checks-Effects-Interactions* + `nonReentrant`).
4. **Anti-Duplikasi & Jejak Audit Permanen:** Status `isUsed` dikunci permanen oleh Gatekeeper saat *check-in* (`ActionType.CHECKIN`), dan seluruh riwayat (`MINT` -> `RESALE` -> `CHECKIN`) tersimpan permanen on-chain.

> [!NOTE]
> **Batasan Desain (*Sybil Attack*):** Tanpa mekanisme KYC/*whitelist* identitas di luar rantai, Smart Contract tidak dapat mencegah satu orang membuat banyak alamat wallet berbeda. Keterbatasan ini dimitigasi secara ekonomi melalui kuncian batas harga `maxResalePrice` agar calo tetap tidak dapat mengambil keuntungan dari goreng harga di dalam sistem.

---

## Fitur Utama & Peran Pengguna (RBAC)

| Peran | Slot Akun Demo | Hak Akses & Fungsionalitas |
| :--- | :--- | :--- |
| **Organizer (Admin)** | `PRIVATE_KEY` (Akun 0) | Membuat event berbayar (`price > 0`) beserta `maxPerWallet`, `maxResalePrice`, dan `royaltyBps`; membuka/menutup penjualan; mengatur wallet **Gatekeeper**; serta menarik dana (`withdraw`). |
| **Gatekeeper** | `DEMO_KEYS[0]` (`Demo 1`) | Memverifikasi keabsahan tiket dari payload QR atau input manual dan mengeksekusi *check-in* permanen (`isUsed = true`). |
| **Pembeli 1 & 2** | `DEMO_KEYS[1..2]` (`Demo 2` & `Demo 3`) | Membeli tiket primer, melihat koleksi QR Code di **Tiket Saya**, memasang/membatalkan/membeli tiket di **Fair Resale**, serta mengaudit riwayat kepemilikan on-chain. |

---

## Arsitektur & Teknologi

* **Blockchain Tooling:** `cmu` CLI `1.7.6` (`compile`, `test`, `audit`, `deploy`, `node`)
* **Smart Contract:** Solidity `^0.8.20` (dikompilasi pada `0.8.39` via `cmu`) — [`contracts/EventTicketNFT.sol`](contracts/EventTicketNFT.sol)
* **Backend:** Node.js `v24`, Express `^5.3.0`, `ethers.js` `^6.18.0`, `qrcode` `^1.5.4`
* **Frontend:** Server-rendered EJS `^7.0.2` + Vanilla CSS/JS
* **Pemisahan On-Chain vs Off-Chain:**
  * **On-Chain:** Data event, harga, kuota, aturan anti-calo, kepemilikan NFT, listing resale, status `isUsed`, daftar Gatekeeper, saldo tarik Organizer, dan riwayat perpindahan tiket.
  * **Off-Chain (`data/events.json`):** Tanggal tampilan, jam, lokasi venue, deskripsi panjang, dan poster untuk menghemat biaya gas.

---

## Struktur Direktori Aktual

```text
blockchain-anticalotix/
├── AGENTS.md                        # Regulasi proyek, invarian kontrak, & konvensi Git
├── README.md                        # Dokumentasi utama repository
├── cmu.config.js                    # Konfigurasi jaringan local & mainnet CointMU
├── .env.example                     # Template konfigurasi lingkungan (salin ke .env)
├── .gitignore
├── package.json
├── contracts/
│   └── EventTicketNFT.sol           # Smart Contract utama
├── deploy/
│   └── 01_deploy.js                 # Skrip deploy kontrak via `cmu deploy`
├── test/
│   └── EventTicketNFT.test.js       # Suite uji Mocha/Chai (TC-01 s.d. TC-10 + edge case)
├── scripts/
│   ├── newkeys.js                   # Generator wallet demo
│   ├── seed.js                      # Kirim saldo CMU demo, buat 2 event awal & set Gatekeeper
│   └── scenario.js                  # Skrip uji end-to-end terhadap node RPC aktif
├── data/
│   └── events.json                  # Metadata off-chain event
└── apps/
    ├── app.js                       # Server Express & routing
    ├── services/
    │   ├── ticketing.js             # Integrasi ethers.js v6, QR generator & error handler
    │   └── eventsStore.js           # Pengelola JSON metadata off-chain
    ├── public/
    │   ├── css/style.css
    │   └── js/app.js
    └── views/
        ├── head.ejs & foot.ejs
        ├── login.ejs
        ├── index.ejs
        ├── resale.ejs
        ├── my-tickets.ejs
        ├── ticket-detail.ejs
        ├── organizer.ejs
        └── gatekeeper.ejs
```

---

## Panduan Setup & Menjalankan Aplikasi

### 1. Persiapan Lingkungan
```powershell
# 1. Install dependensi Node.js
npm install

# 2. Salin template konfigurasi ke .env (JANGAN commit .env ke Git!)
copy .env.example .env

# 3. Generate 3 akun demo lalu tempel output DEMO_KEYS=... ke .env
node scripts/newkeys.js 3
```
Isi `PRIVATE_KEY` pada `.env` dengan private key akun deployer/Organizer, dan pastikan `RPC_URL` + `CHAIN_ID=1912` sesuai jaringan CointMU yang aktif (atau isi `networks.mainnet.url` di `cmu.config.js` bila men-deploy ke endpoint RPC Prodi TI UMY).

### 2. Compile, Audit & Unit Test (`cmu`)
```powershell
cmu compile --yes
cmu test --yes --gas
```

### 3. Deploy, Seeding & Menjalankan Server Web
```powershell
# 1. Pastikan node/tunnel RPC aktif, lalu deploy kontrak:
cmu deploy --yes

# 2. Salin alamat kontrak hasil deploy ke CONTRACT_ADDRESS di file .env
#    (Catatan deploy uji lokal/tunnel sebelumnya: 0x7ecf8215e585606B237971b57F3E671A72D282de pada chain 1912)

# 3. Isi saldo demo, buat event awal, dan aktifkan Gatekeeper:
npm run seed

# 4. (Opsional) Jalankan skrip uji skenario CLI:
npm run scenario

# 5. Jalankan aplikasi web di http://localhost:3000
npm start
```

---

## Skenario Demo Presentasi

1. **Login sebagai `Demo 2 (Pembeli 1)` (`/login` -> `/`):** Beli tiket pada Event #2 (`0.5 CMU`, maks/wallet `1`) -> sukses; coba beli lagi -> ditolak (`Melebihi batas beli primer per wallet`).
2. **QR & Anti-Goreng Harga (`/my-tickets`):** Tampilkan QR Code tiket; coba jual ulang seharga `5 CMU` -> ditolak (`Harga melebihi batas anti-calo`); pasang jual ulang wajar `0.55 CMU` -> sukses.
3. **Fair Resale & Audit Trail (`Demo 3 (Pembeli 2)` di `/resale` & `/ticket/:id`):** Beli tiket resale `0.55 CMU`, cek QR payload baru milik `Demo 3`, dan buka detail tiket untuk melihat riwayat on-chain `MINT -> RESALE`.
4. **Check-In & Anti-Duplikasi (`Demo 1 (Gatekeeper)` di `/gatekeeper`):** Cek validitas QR (`TIKET VALID`), konfirmasi check-in permanen, lalu cek ulang payload yang sama -> ditolak (`Sudah pernah Check-In`).
5. **Withdraw Organizer (`Organizer` di `/organizer`):** Cek akumulasi pendapatan primer + royalti 5% dan tarik saldo lewat **Withdraw Pendapatan** hingga saldo kontrak kembali `0 CMU`.

> [!WARNING]
> **Keamanan Kredensial:** Jangan pernah melakukan *commit* file `.env` atau menuliskan `PRIVATE_KEY` asli ke repository GitHub. Pastikan `.env` selalu terdaftar di `.gitignore`.

---

## Tim Pengembang — Kelompok 2 (Kelas Blockchain A)

**Dosen Pengampu:** Ir. Eko Prasetyo, M.Eng., Ph.D.  
**Program Studi Teknologi Informasi — Fakultas Teknik — Universitas Muhammadiyah Yogyakarta**

| No | Nama Anggota | NIM | Fokus Tanggung Jawab |
| :---: | :--- | :---: | :--- |
| 1 | Yudha Putra Ramadhan | `20230140062` | Ketua Tim & Smart Contract (`EventTicketNFT.sol`) |
| 2 | Farhat Asharfillah | `20230140093` | Backend Express.js & Integrasi `ethers.js` v6 |
| 3 | Dimas Wahyu Habibi | `20230140078` | Frontend EJS, Styling UI & Integrasi QR Code |
| 4 | Gagat Padi Yogaradhana | `20230140030` | Konfigurasi `cmu`, Deploy & Skrip `seed.js` |
| 5 | Fairuz Anindya Kurnia | `20230140013` | Pengujian Skenario & Dokumentasi Laporan |
| 6 | Syafito Dennova | `20230140098` | Pendukung Backend & Data Off-Chain (`data/events.json`) |
| 7 | Nauval Zuhdi Rabbani | `20230140061` | Penyusunan Slide Presentasi & Pendukung Pengujian |
