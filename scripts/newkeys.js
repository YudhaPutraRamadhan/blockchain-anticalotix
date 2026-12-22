"use strict";

// Generator wallet demo untuk simulasi peran tanpa MetaMask:
//   node scripts/newkeys.js 3
const { ethers } = require("ethers");

const count = Math.max(1, Number(process.argv[2] || 3));
const roleLabels = ["Gatekeeper", "Pembeli 1", "Pembeli 2"];

const wallets = Array.from({ length: count }, () => ethers.Wallet.createRandom());

console.log("Wallet demo baru berhasil dibuat:");
wallets.forEach((w, idx) => {
  const role = roleLabels[idx] || `Pengguna ${idx + 1}`;
  console.log(`- Demo ${idx + 1} (${role}): ${w.address}`);
});

console.log("\nSalin baris di bawah ini ke file .env (jangan commit ke Git!):");
console.log("DEMO_KEYS=" + wallets.map((w) => w.privateKey).join(","));
