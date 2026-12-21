# AntiCaloTix — Sistem Tiket Event Anti-Calo Berbasis NFT

**AntiCaloTix** adalah aplikasi web terdesentralisasi (dApp) untuk penjualan dan verifikasi tiket event berbasis **NFT** pada jaringan blockchain internal **Prodi TI UMY (CointMU)**. Seluruh aturan anti-calo, pembagian royalti jual ulang yang adil (*Fair Resale*), hingga penguncian status *check-in* tiket ditegakkan langsung oleh **Smart Contract** (`EventTicketNFT.sol`) sehingga tidak dapat dimanipulasi oleh admin web maupun pihak ketiga.

---

## Latar Belakang Masalah

Sistem tiket konvensional berbasis PDF atau QR statis memiliki tiga celah utama:
1. **Penimbunan Tiket (*Bulk Buying*):** Satu pihak dapat memborong tiket dalam jumlah besar saat penjualan dibuka.
2. **Harga Jual Ulang Tidak Terkendali (*Price Gouging*):** Calo menaikkan harga jual ulang berkali-kali lipat di luar kontrol penyelenggara.
3. **Pemalsuan & Duplikasi Tiket:** Satu file tiket/QR dapat digandakan dan dijual ke beberapa pembeli sekaligus.

### Peran Blockchain pada AntiCaloTix
- **Aturan Terkunci di Smart Contract:** Batas pembelian per wallet (`maxPerWallet`) dan batas maksimum harga *resale* (`maxResalePrice`) dijalankan otomatis oleh kode di blockchain.
- **Kepemilikan Tunggal & Pembayaran Atomik:** Perpindahan NFT dan pembagian koin `CMU` (pembayaran penjual + royalti otomatis ke Organizer) terjadi dalam satu transaksi atomik tanpa rekening perantara.
- **Jejak Audit Permanen & Anti-Duplikasi:** Riwayat perpindahan (`MINT` -> `RESALE` -> `CHECKIN`) dan status `isUsed` tercatat permanen on-chain.

---

## Fitur Utama & Peran Pengguna (RBAC)

| Peran | Hak Akses & Fungsionalitas |
| :--- | :--- |
| **Organizer (Admin)** | Membuat event baru beserta aturan anti-calo (`maxPerWallet`, `maxResalePrice`, persentase royalti), membuka/menutup penjualan tiket, mendaftarkan/menghapus **Gatekeeper**, dan menarik hasil penjualan (`withdraw`). |
| **Pembeli / Pemilik Tiket** | Membeli tiket primer sesuai batas kuota, melihat tiket & QR Code di halaman **Tiket Saya**, memasang/membatalkan/membeli tiket di pasar **Fair Resale**, serta mengecek riwayat kepemilikan on-chain. |
| **Gatekeeper** | Memverifikasi keabsahan tiket berdasarkan `tokenId` & alamat pemilik (melalui QR Code) serta mengeksekusi *check-in* permanen (`isUsed = true`) di pintu masuk venue. |

---

## Arsitektur & Teknologi

* **Blockchain Network:** Server & jaringan blockchain internal Prodi TI UMY (**CointMU**, EVM Chain ID `1912`, native coin `CMU`)
* **Blockchain Tooling:** `cmu` CLI (`create`, `compile`, `test`, `audit`, `deploy`, `node`)
* **Smart Contract:** Solidity `^0.8.20` (`contracts/EventTicketNFT.sol`)
* **Backend:** Node.js + Express.js + `ethers.js` v6
* **Frontend:** EJS + Vanilla CSS/JS + `qrcode`
* **Simulasi Wallet:** Custodial demo wallet berbasis `.env` & cookie (menggunakan private key dari instruktur sebagai Organizer/deployer dan akun demo untuk Gatekeeper & Pembeli, tanpa MetaMask)

### Pemisahan Data On-Chain vs Off-Chain
* **On-Chain (`EventTicketNFT.sol`):** Data event, harga, kuota, aturan anti-calo, kepemilikan NFT, daftar *resale*, status `isUsed`, daftar Gatekeeper, saldo tarik Organizer, dan riwayat perpindahan tiket.
* **Off-Chain (`data/events.json`):** Deskripsi panjang acara, tanggal/jam tampilan, lokasi detail, dan poster event untuk menghemat biaya gas.

---

## Rencana Struktur Direktori

```text
project-akhir-blockchain/
├── AGENTS.md                    # Regulasi & panduan kerja agen/developer pada proyek ini
├── README.md                    # Dokumentasi utama proyek
├── cmu.config.js                # Konfigurasi jaringan local & Prodi TI UMY, compiler 0.8.20
├── .env                         # Konfigurasi lokal rahasia (WAJIB masuk .gitignore)
├── .env.example                 # Template konfigurasi lingkungan untuk anggota tim
├── .gitignore
├── package.json
├── contracts/
│   └── EventTicketNFT.sol       # Smart Contract utama (Event, Mint, Fair Resale, Check-In)
├── deploy/
│   └── 01_deploy.js             # Skrip deploy untuk `cmu deploy`
├── scripts/
│   ├── newkeys.js               # Generator wallet demo
│   ├── seed.js                  # Isi saldo CMU akun demo, buat event awal & set Gatekeeper
│   └── scenario.js              # Pengujian otomatis skenario normal & penolakan calo
├── data/
│   └── events.json              # Metadata event off-chain
└── apps/
    ├── app.js                   # Server Express & routing
    ├── services/
    │   └── ticketing.js         # Integrasi ethers.js v6 ke Smart Contract
    ├── public/                  # Aset statis CSS & JS
    └── views/                   # Template EJS (login, katalog, resale, my-tickets, organizer, gatekeeper)
```

---

## Roadmap Implementasi

1. **Fase 0 — Setup Workspace & GitHub:** Penyusunan `AGENTS.md`, inisialisasi proyek `cmu`, konfigurasi `.gitignore` & `.env.example`, serta setup repository GitHub.
2. **Fase 1 — Smart Contract & Pengujian *(Contract-First)*:** Penulisan `EventTicketNFT.sol`, `cmu compile`, `cmu audit`, serta pengujian skenario positif dan penolakan calo di node lokal.
3. **Fase 2 — Backend & Seeding:** Pembuatan `scripts/newkeys.js`, `scripts/seed.js`, penyimpanan off-chain `data/events.json`, service `ethers.js` v6, dan Express routes.
4. **Fase 3 — Frontend EJS & QR Code:** Implementasi seluruh halaman web, generator QR Code tiket, dan uji coba multi-browser.
5. **Fase 4 — Deploy Network Prodi TI UMY & Finalisasi:** Deploy ke jaringan blockchain internal Prodi TI UMY, verifikasi end-to-end, dan persiapan presentasi demo.

---

## Panduan Setup & Menjalankan (Akan Dilengkapi Setelah Implementasi)

```powershell
# 1. Install dependensi (setelah package.json dibuat)
npm install

# 2. Salin template environment dan isi PRIVATE_KEY serta konfigurasi jaringan
copy .env.example .env

# 3. Generate akun demo untuk Gatekeeper dan Pembeli
node scripts/newkeys.js 3

# 4. Compile, audit, dan jalankan pengujian Smart Contract
cmu compile
cmu audit
cmu test

# 5. Deploy Smart Contract & isi data awal
cmu deploy
node scripts/seed.js

# 6. Jalankan aplikasi web
npm start
```

> [!WARNING]
> **Keamanan Kredensial:** Jangan pernah melakukan *commit* file `.env` atau menuliskan `PRIVATE_KEY` asli ke dalam repository GitHub. Pastikan `.env` selalu terdaftar di `.gitignore`.

---

## Tim Pengembang — Kelompok 2 (Kelas Blockchain A)

**Dosen Pengampu:** Ir. Eko Prasetyo, M.Eng., Ph.D.  
**Program Studi Teknologi Informasi — Fakultas Teknik — Universitas Muhammadiyah Yogyakarta**

| No | Nama Anggota | NIM | Fokus Tanggung Jawab |
| :---: | :--- | :---: | :--- |
| 1 | Yudha Putra Ramadhan | `20230140062` | Ketua Tim & Smart Contract (`EventTicketNFT.sol`) |
| 2 | Farhat Asharfillah | `20230140093` | Backend Express.js & Integrasi `ethers.js` v6 |
| 3 | Dimas Wahyu Habibi | `20230140078` | Frontend EJS, Styling UI & Integrasi QR Code |
| 4 | Gagat Padi Yogaradhana | `20230140030` | Konfigurasi `cmu`, Deploy Network Prodi & `seed.js` |
| 5 | Fairuz Anindya Kurnia | `20230140013` | Pengujian Skenario & Dokumentasi Laporan |
| 6 | Syafito Dennova | `20230140098` | Pendukung Backend & Data Off-Chain (`data/events.json`) |
| 7 | Nauval Zuhdi Rabbani | `20230140061` | Penyusunan Slide Presentasi & Pendukung Pengujian |
