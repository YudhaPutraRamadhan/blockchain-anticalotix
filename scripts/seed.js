"use strict";

const { ethers } = require("ethers");
const fs = require("node:fs");
const path = require("node:path");
const { upsertEventMeta } = require("../apps/services/eventsStore");

try {
  process.loadEnvFile(".env");
} catch {}

const RPC_URL = process.env.RPC_URL || "http://127.0.0.1:8585";
const CHAIN_ID = Number(process.env.CHAIN_ID || 1912);
const SYMBOL = process.env.SYMBOL || "CMU";
const CONTRACT_ADDRESS = (process.env.CONTRACT_ADDRESS || "").trim();
const ABI_PATH = path.resolve("artifacts", "EventTicketNFT.json");
const FUND_PER_WALLET = process.env.SEED_FUND_AMOUNT || "4";

const SEED_EVENTS = [
  {
    name: "Konser Musik Kampus UMY 2026",
    price: "1",
    maxSupply: 20,
    maxPerWallet: 2,
    maxResalePrice: "1.1",
    royaltyBps: 500, // 5%
    meta: {
      date: "2026-12-28",
      time: "19:00 WIB",
      location: "Sportorium UMY, Yogyakarta",
      description:
        "Konser musik tahunan kampus dengan sistem tiket NFT anti-calo. Maksimal 2 tiket per wallet dan batas jual ulang 110% dari harga asli.",
      poster: "/images/event-concert.png",
    },
  },
  {
    name: "Seminar Nasional Blockchain TI UMY",
    price: "0.5",
    maxSupply: 30,
    maxPerWallet: 1,
    maxResalePrice: "0.55",
    royaltyBps: 500, // 5%
    meta: {
      date: "2027-01-10",
      time: "09:00 WIB",
      location: "Gedung AR Fachruddin B Lt. 5, UMY",
      description:
        "Seminar teknologi Web3 dan Smart Contract oleh Prodi TI UMY. Ketat 1 tiket per wallet untuk mencegah penimbunan.",
      poster: "/images/event-seminar.png",
    },
  },
];

async function main() {
  if (!ethers.isAddress(CONTRACT_ADDRESS)) {
    throw new Error("CONTRACT_ADDRESS belum valid atau belum diisi di .env");
  }
  if (!process.env.PRIVATE_KEY) {
    throw new Error("PRIVATE_KEY belum diisi di .env");
  }

  const demoKeys = (process.env.DEMO_KEYS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (demoKeys.length < 3) {
    throw new Error("Butuh minimal 3 DEMO_KEYS di .env. Jalankan: node scripts/newkeys.js 3");
  }

  const provider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID, {
    cacheTimeout: -1,
    staticNetwork: true,
  });

  if ((await provider.getCode(CONTRACT_ADDRESS)) === "0x") {
    throw new Error(`Contract tidak ditemukan di ${CONTRACT_ADDRESS} (${RPC_URL})`);
  }

  const organizer = new ethers.Wallet(process.env.PRIVATE_KEY, provider);
  const demoWallets = demoKeys.map((k) => new ethers.Wallet(k, provider));
  const gatekeeper = demoWallets[0];

  const json = JSON.parse(fs.readFileSync(ABI_PATH, "utf8"));
  const abi = Array.isArray(json) ? json : json.abi;
  const contract = new ethers.Contract(CONTRACT_ADDRESS, abi, organizer);

  console.log("Network  :", RPC_URL, `(chainId ${CHAIN_ID})`);
  console.log("Contract :", CONTRACT_ADDRESS);
  console.log("Organizer:", organizer.address);

  // 1. Kirim saldo native ke 3 akun demo
  for (const [idx, wallet] of demoWallets.entries()) {
    const tx = await organizer.sendTransaction({
      to: wallet.address,
      value: ethers.parseEther(FUND_PER_WALLET),
    });
    await tx.wait();
    console.log(`+ Demo ${idx + 1} (${wallet.address}) diisi ${FUND_PER_WALLET} ${SYMBOL}`);
  }

  // 2. Buat event contoh & daftarkan Demo 1 sebagai Gatekeeper
  for (const item of SEED_EVENTS) {
    const tx = await contract.createEvent(
      item.name,
      ethers.parseEther(item.price),
      item.maxSupply,
      item.maxPerWallet,
      ethers.parseEther(item.maxResalePrice),
      item.royaltyBps
    );
    await tx.wait();

    const eventId = Number(await contract.nextEventId()) - 1;
    console.log(`+ Event #${eventId} "${item.name}" dibuat (harga ${item.price} ${SYMBOL}, max/wallet ${item.maxPerWallet})`);

    const gkTx = await contract.setGatekeeper(eventId, gatekeeper.address, true);
    await gkTx.wait();
    console.log(`  Gatekeeper Demo 1 (${gatekeeper.address}) aktif untuk Event #${eventId}`);

    upsertEventMeta(eventId, item.meta);
  }

  console.log("\nSeeding selesai. Metadata off-chain tersimpan di data/events.json.");
}

main().catch((err) => {
  console.error("Seed gagal:", err.reason || err.shortMessage || err.message || err);
  process.exitCode = 1;
});
