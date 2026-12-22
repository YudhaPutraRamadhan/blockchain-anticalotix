"use strict";

// Skenario uji end-to-end terhadap node aktif & CONTRACT_ADDRESS di .env:
// Jalankan SETELAH `cmu deploy` dan `node scripts/seed.js`.
const { ethers } = require("ethers");
const fs = require("node:fs");
const path = require("node:path");

try {
  process.loadEnvFile(".env");
} catch {}

const RPC_URL = process.env.RPC_URL || "http://127.0.0.1:8585";
const CHAIN_ID = Number(process.env.CHAIN_ID || 1912);
const SYMBOL = process.env.SYMBOL || "CMU";
const CONTRACT_ADDRESS = (process.env.CONTRACT_ADDRESS || "").trim();
const ABI_PATH = path.resolve("artifacts", "EventTicketNFT.json");

const ACTION_NAMES = ["MINT", "RESALE", "CHECKIN"];

async function mustRevert(label, fn) {
  try {
    const tx = await fn();
    if (tx && typeof tx.wait === "function") await tx.wait();
    throw new Error(`GAGAL: "${label}" seharusnya ditolak oleh Smart Contract`);
  } catch (err) {
    if (err.message && err.message.startsWith("GAGAL:")) throw err;
    console.log(`  [PASS - DITOLAK] ${label} -> ${err.reason || err.shortMessage || err.code || "Reverted"}`);
  }
}

async function main() {
  if (!ethers.isAddress(CONTRACT_ADDRESS)) {
    throw new Error("CONTRACT_ADDRESS belum valid di .env");
  }
  if (!process.env.PRIVATE_KEY) {
    throw new Error("PRIVATE_KEY belum diisi di .env");
  }

  const demoKeys = (process.env.DEMO_KEYS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (demoKeys.length < 3) {
    throw new Error("Butuh 3 DEMO_KEYS di .env (Gatekeeper, Pembeli 1, Pembeli 2)");
  }

  const provider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID, {
    cacheTimeout: -1,
    staticNetwork: true,
  });
  const organizer = new ethers.Wallet(process.env.PRIVATE_KEY, provider);
  const gatekeeper = new ethers.Wallet(demoKeys[0], provider);
  const buyer1 = new ethers.Wallet(demoKeys[1], provider);
  const buyer2 = new ethers.Wallet(demoKeys[2], provider);

  const json = JSON.parse(fs.readFileSync(ABI_PATH, "utf8"));
  const abi = Array.isArray(json) ? json : json.abi;
  const contract = new ethers.Contract(CONTRACT_ADDRESS, abi, provider);

  const price = ethers.parseEther("2");
  const maxResale = ethers.parseEther("2.2");

  // Buat event uji khusus agar skenario selalu terisolasi dan deterministik
  console.log("1. Membuat event uji...");
  let tx = await contract
    .connect(organizer)
    .createEvent("Uji Skenario Anti-Calo", price, 5, 2, maxResale, 500);
  await tx.wait();
  const eventId = Number(await contract.nextEventId()) - 1;
  tx = await contract.connect(organizer).setGatekeeper(eventId, gatekeeper.address, true);
  await tx.wait();
  console.log(`  [PASS] Event #${eventId} dibuat & Demo 1 jadi Gatekeeper`);

  console.log("\n2. Pembelian primer & uji batas maxPerWallet...");
  for (let i = 1; i <= 2; i++) {
    tx = await contract.connect(buyer1).buyTicket(eventId, { value: price });
    await tx.wait();
    console.log(`  [PASS] Pembeli 1 beli tiket ke-${i}`);
  }
  const tokenId = Number(await contract.nextTokenId()) - 1;
  await mustRevert("Pembeli 1 mencoba beli tiket ke-3 (> maxPerWallet=2)", () =>
    contract.connect(buyer1).buyTicket(eventId, { value: price })
  );

  console.log("\n3. Fair Resale & uji batas harga anti-calo...");
  await mustRevert("Pembeli 1 mencoba list 5 CMU (> maxResalePrice=2.2 CMU)", () =>
    contract.connect(buyer1).listForResale(tokenId, ethers.parseEther("5"))
  );

  tx = await contract.connect(buyer1).listForResale(tokenId, maxResale);
  await tx.wait();
  tx = await contract.connect(buyer2).buyResaleTicket(tokenId, { value: maxResale });
  await tx.wait();
  console.log(`  [PASS] Tiket #${tokenId} terjual ulang ke Pembeli 2 seharga 2.2 ${SYMBOL}`);

  console.log("\n4. Check-In Gatekeeper & uji anti-duplikasi...");
  tx = await contract.connect(gatekeeper).checkInTicket(tokenId, buyer2.address);
  await tx.wait();
  console.log(`  [PASS] Tiket #${tokenId} berhasil check-in`);

  await mustRevert("Double check-in tiket yang sama", () =>
    contract.connect(gatekeeper).checkInTicket(tokenId, buyer2.address)
  );
  await mustRevert("Jual ulang tiket yang sudah dipakai", () =>
    contract.connect(buyer2).listForResale(tokenId, price)
  );

  console.log(`\n5. Riwayat On-Chain Tiket #${tokenId}:`);
  const history = await contract.getTicketHistory(tokenId);
  for (const h of history) {
    const time = new Date(Number(h.timestamp) * 1000).toLocaleString("id-ID");
    console.log(
      `  - ${ACTION_NAMES[Number(h.action)] || h.action} | ${h.from} -> ${h.to} | ${ethers.formatEther(h.price)} ${SYMBOL} | ${time}`
    );
  }
}

main().catch((err) => {
  console.error("Scenario gagal:", err.reason || err.shortMessage || err.message || err);
  process.exitCode = 1;
});
