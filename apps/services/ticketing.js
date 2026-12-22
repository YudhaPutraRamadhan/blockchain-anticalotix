"use strict";

const { ethers } = require("ethers");
const QRCode = require("qrcode");
const fs = require("node:fs");
const path = require("node:path");
const { getEventMeta, upsertEventMeta } = require("./eventsStore");

try {
  process.loadEnvFile(".env");
} catch {}

const RPC_URL = process.env.RPC_URL || "http://127.0.0.1:8585";
const CHAIN_ID = Number(process.env.CHAIN_ID || 1912);
const SYMBOL = process.env.SYMBOL || "CMU";
const CONTRACT_ADDRESS = (process.env.CONTRACT_ADDRESS || "").trim();
const ABI_PATH = path.resolve(__dirname, "..", "..", "artifacts", "EventTicketNFT.json");

const ACTION_LABELS = ["MINT", "RESALE", "CHECKIN"];

const ROLE_META = [
  { label: "Organizer (Admin)", role: "organizer" },
  { label: "Demo 1 (Gatekeeper)", role: "gatekeeper" },
  { label: "Demo 2 (Pembeli 1)", role: "buyer" },
  { label: "Demo 3 (Pembeli 2)", role: "buyer" },
];

const provider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID, {
  cacheTimeout: -1,
  staticNetwork: true,
});

// Simpan Wallet signer terpisah di dalam module agar private key tidak pernah terekspos ke views/res.locals
const walletRegistry = new Map();
const users = [];

function initUsers() {
  if (users.length > 0) return;
  const rawKeys = [
    (process.env.PRIVATE_KEY || "").trim(),
    ...(process.env.DEMO_KEYS || "")
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean),
  ];

  rawKeys.forEach((key, idx) => {
    if (!key) return;
    try {
      const wallet = new ethers.Wallet(key, provider);
      const meta = ROLE_META[idx] || { label: `Demo ${idx}`, role: "buyer" };
      walletRegistry.set(idx, wallet);
      users.push({
        idx,
        label: meta.label,
        role: meta.role,
        address: wallet.address,
      });
    } catch {
      // Abaikan format private key placeholder (misal dari .env yang belum diisi lengkap)
    }
  });
}

initUsers();

let cachedContract = null;

function getContract() {
  if (cachedContract) return cachedContract;
  if (!ethers.isAddress(CONTRACT_ADDRESS)) {
    throw new Error("CONTRACT_ADDRESS belum valid atau belum diisi di .env");
  }
  if (!fs.existsSync(ABI_PATH)) {
    throw new Error("Artifact EventTicketNFT.json tidak ditemukan. Jalankan `cmu compile` terlebih dahulu.");
  }
  const json = JSON.parse(fs.readFileSync(ABI_PATH, "utf8"));
  const abi = Array.isArray(json) ? json : json.abi;
  cachedContract = new ethers.Contract(CONTRACT_ADDRESS, abi, provider);
  return cachedContract;
}

function getWallet(user) {
  const wallet = user ? walletRegistry.get(user.idx) : null;
  if (!wallet) {
    throw new Error("Wallet untuk akun aktif belum terkonfigurasi di .env");
  }
  return wallet;
}

function connect(user) {
  return getContract().connect(getWallet(user));
}

const short = (address) => {
  if (!address || address === ethers.ZeroAddress) return "-";
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
};

const who = (address) => {
  if (!address || address === ethers.ZeroAddress) return "-";
  const found = users.find((u) => u.address.toLowerCase() === address.toLowerCase());
  return found ? `${found.label} (${short(address)})` : short(address);
};

const formatDate = (ts) => new Date(Number(ts) * 1000).toLocaleString("id-ID");
const formatBalance = (wei) => ethers.formatEther(wei);

function errText(error) {
  if (!error) return "Terjadi kesalahan yang tidak diketahui";
  if (error.reason) return error.reason;
  const msg = error.shortMessage || error.message || String(error);
  if (msg.includes("missing revert data") || error.code === "CALL_EXCEPTION") {
    return "Transaksi ditolak oleh Smart Contract (periksa aturan kuota, harga, hak akses, atau status tiket)";
  }
  return msg;
}

function shapeEvent(ev) {
  const id = Number(ev.id);
  const maxSupply = Number(ev.maxSupply);
  const mintedCount = Number(ev.mintedCount);
  const meta = getEventMeta(id);
  return {
    id,
    name: ev.name,
    organizer: ev.organizer,
    organizerLabel: who(ev.organizer),
    price: ethers.formatEther(ev.price),
    priceWei: ev.price,
    maxSupply,
    mintedCount,
    remainingSupply: Math.max(0, maxSupply - mintedCount),
    maxPerWallet: Number(ev.maxPerWallet),
    maxResalePrice: ethers.formatEther(ev.maxResalePrice),
    maxResalePriceWei: ev.maxResalePrice,
    royaltyBps: Number(ev.royaltyBps),
    royaltyPercent: (Number(ev.royaltyBps) / 100).toFixed(2).replace(/\.00$/, ""),
    isActive: Boolean(ev.isActive),
    ...meta,
  };
}

function shapeTicket(t, evMap) {
  const eventId = Number(t.eventId);
  const ev = evMap?.get(eventId) || null;
  return {
    tokenId: Number(t.tokenId),
    eventId,
    eventName: ev ? ev.name : `Event #${eventId}`,
    originalPrice: ev ? ev.price : "0",
    maxResalePrice: ev ? ev.maxResalePrice : "0",
    owner: t.owner,
    ownerLabel: who(t.owner),
    isUsed: Boolean(t.isUsed),
    mintedAt: formatDate(t.mintedAt),
  };
}

async function generateTicketQrDataUrl(tokenId, ownerAddress) {
  const payload = JSON.stringify({
    tokenId: Number(tokenId),
    owner: ownerAddress,
  });
  return QRCode.toDataURL(payload, { width: 220, margin: 1 });
}

function parseQrOrFields(rawPayload, fallbackTokenId, fallbackOwner) {
  if (rawPayload && String(rawPayload).trim()) {
    const text = String(rawPayload).trim();
    try {
      const parsed = JSON.parse(text);
      return {
        tokenId: Number(parsed.tokenId),
        claimedOwner: String(parsed.owner || "").trim(),
      };
    } catch {
      const parts = text.split(/[\s,|]+/).filter(Boolean);
      if (parts.length >= 2) {
        return {
          tokenId: Number(parts[0]),
          claimedOwner: parts[1].trim(),
        };
      }
    }
  }
  return {
    tokenId: Number(fallbackTokenId),
    claimedOwner: String(fallbackOwner || "").trim(),
  };
}

// ===== Read Services =====

async function getEventsCatalog(viewerAddress = null) {
  const contract = getContract();
  const rawEvents = await contract.getAllEvents();
  const events = rawEvents.map(shapeEvent);

  if (viewerAddress && ethers.isAddress(viewerAddress)) {
    await Promise.all(
      events.map(async (ev) => {
        const [bought, activeOwned] = await Promise.all([
          contract.boughtCount(ev.id, viewerAddress),
          contract.activeOwnedCount(ev.id, viewerAddress),
        ]);
        ev.viewerBoughtCount = Number(bought);
        ev.viewerActiveOwnedCount = Number(activeOwned);
      })
    );
  }
  return events.reverse();
}

async function getResaleListings() {
  const contract = getContract();
  const [rawEvents, [listedTickets, listingDetails]] = await Promise.all([
    contract.getAllEvents(),
    contract.getAllResaleListings(),
  ]);
  const evMap = new Map(rawEvents.map((e) => [Number(e.id), shapeEvent(e)]));

  return listedTickets
    .map((t, idx) => {
      const shaped = shapeTicket(t, evMap);
      const listing = listingDetails[idx];
      return {
        ...shaped,
        isListed: Boolean(listing.isListed),
        resalePrice: ethers.formatEther(listing.price),
        seller: listing.seller,
        sellerLabel: who(listing.seller),
      };
    })
    .reverse();
}

async function getMyTickets(ownerAddress) {
  const contract = getContract();
  const [rawEvents, ownedTickets] = await Promise.all([
    contract.getAllEvents(),
    contract.getTicketsByOwner(ownerAddress),
  ]);
  const evMap = new Map(rawEvents.map((e) => [Number(e.id), shapeEvent(e)]));

  const enriched = await Promise.all(
    ownedTickets.map(async (t) => {
      const base = shapeTicket(t, evMap);
      const [listing, qrDataUrl] = await Promise.all([
        contract.listings(base.tokenId),
        generateTicketQrDataUrl(base.tokenId, base.owner),
      ]);
      return {
        ...base,
        isListed: Boolean(listing.isListed),
        listingPrice: listing.isListed ? ethers.formatEther(listing.price) : null,
        qrDataUrl,
        qrPayload: JSON.stringify({ tokenId: base.tokenId, owner: base.owner }),
      };
    })
  );

  return enriched.reverse();
}

async function getTicketDetail(tokenId) {
  const id = Number(tokenId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error("ID tiket tidak valid");
  }
  const contract = getContract();
  const [rawTicket, listing, rawHistory] = await Promise.all([
    contract.tickets(id),
    contract.listings(id),
    contract.getTicketHistory(id),
  ]);
  if (Number(rawTicket.tokenId) === 0) {
    throw new Error("Tiket tidak ditemukan");
  }
  const rawEvent = await contract.events(rawTicket.eventId);
  const ev = shapeEvent(rawEvent);
  const evMap = new Map([[ev.id, ev]]);
  const ticket = shapeTicket(rawTicket, evMap);
  const qrDataUrl = await generateTicketQrDataUrl(ticket.tokenId, ticket.owner);

  const history = rawHistory.map((r) => ({
    action: ACTION_LABELS[Number(r.action)] || String(r.action),
    from: r.from,
    fromLabel: who(r.from),
    to: r.to,
    toLabel: who(r.to),
    price: ethers.formatEther(r.price),
    time: formatDate(r.timestamp),
  }));

  return {
    ticket: {
      ...ticket,
      isListed: Boolean(listing.isListed),
      listingPrice: listing.isListed ? ethers.formatEther(listing.price) : null,
      qrDataUrl,
      qrPayload: JSON.stringify({ tokenId: ticket.tokenId, owner: ticket.owner }),
    },
    event: ev,
    history,
  };
}

async function getOrganizerDashboard(organizerAddress) {
  const contract = getContract();
  const [allEvents, pendingWei, contractBalanceWei] = await Promise.all([
    getEventsCatalog(organizerAddress),
    contract.pendingWithdrawals(organizerAddress),
    provider.getBalance(CONTRACT_ADDRESS),
  ]);
  const myEvents = allEvents.filter(
    (ev) => ev.organizer.toLowerCase() === organizerAddress.toLowerCase()
  );
  return {
    events: myEvents,
    pendingWithdrawal: ethers.formatEther(pendingWei),
    contractBalance: ethers.formatEther(contractBalanceWei),
  };
}

// ===== Write Services =====

function parseEtherPositive(raw, label) {
  let parsed;
  try {
    parsed = ethers.parseEther(String(raw ?? "").trim());
  } catch {
    throw new Error(`${label} tidak valid`);
  }
  if (parsed <= 0n) {
    throw new Error(`${label} harus lebih dari 0`);
  }
  return parsed;
}

async function createEvent(user, body) {
  const name = String(body.name || "").trim();
  if (!name) throw new Error("Nama event wajib diisi");

  const price = parseEtherPositive(body.price, "Harga tiket");
  const maxResalePrice = parseEtherPositive(body.maxResalePrice, "Batas harga resale");
  const maxSupply = Number(body.maxSupply);
  const maxPerWallet = Number(body.maxPerWallet);
  const royaltyBps = Number(body.royaltyBps ?? 500);

  if (!Number.isInteger(maxSupply) || maxSupply <= 0) throw new Error("Kuota maksimal tidak valid");
  if (!Number.isInteger(maxPerWallet) || maxPerWallet <= 0) throw new Error("Batas per wallet tidak valid");
  if (!Number.isInteger(royaltyBps) || royaltyBps < 0 || royaltyBps > 1000) {
    throw new Error("Royalti harus antara 0 - 1000 bps (maks 10%)");
  }

  const contract = connect(user);
  const tx = await contract.createEvent(
    name,
    price,
    maxSupply,
    maxPerWallet,
    maxResalePrice,
    royaltyBps
  );
  await tx.wait();

  const eventId = Number(await getContract().nextEventId()) - 1;
  upsertEventMeta(eventId, {
    date: body.date,
    time: body.time,
    location: body.location,
    description: body.description,
    poster: body.poster,
  });

  return `Event #${eventId} "${name}" berhasil dibuat`;
}

async function toggleEventStatus(user, eventId) {
  const id = Number(eventId);
  const tx = await connect(user).toggleEventStatus(id);
  await tx.wait();
  const ev = await getContract().events(id);
  return `Status Event #${id} diubah menjadi ${ev.isActive ? "Aktif" : "Ditutup"}`;
}

async function setGatekeeper(user, eventId, gatekeeperAddress, status) {
  const id = Number(eventId);
  const addr = String(gatekeeperAddress || "").trim();
  if (!ethers.isAddress(addr)) {
    throw new Error("Alamat Gatekeeper tidak valid");
  }
  const active = status === true || status === "true" || status === "1" || status === "on";
  const tx = await connect(user).setGatekeeper(id, addr, active);
  await tx.wait();
  return `Gatekeeper ${short(addr)} ${active ? "diaktifkan" : "dinonaktifkan"} untuk Event #${id}`;
}

async function buyTicket(user, eventId) {
  const id = Number(eventId);
  const ev = await getContract().events(id);
  if (Number(ev.id) === 0) throw new Error("Event tidak ditemukan");

  const tx = await connect(user).buyTicket(id, { value: ev.price });
  await tx.wait();
  const tokenId = Number(await getContract().nextTokenId()) - 1;
  return `Berhasil membeli Tiket #${tokenId} untuk Event #${id} (${ethers.formatEther(ev.price)} ${SYMBOL})`;
}

async function listForResale(user, tokenId, rawPrice) {
  const id = Number(tokenId);
  const resalePrice = parseEtherPositive(rawPrice, "Harga jual ulang");
  const tx = await connect(user).listForResale(id, resalePrice);
  await tx.wait();
  return `Tiket #${id} berhasil dipasang di Fair Resale seharga ${ethers.formatEther(resalePrice)} ${SYMBOL}`;
}

async function cancelResale(user, tokenId) {
  const id = Number(tokenId);
  const tx = await connect(user).cancelResale(id);
  await tx.wait();
  return `Penjualan ulang Tiket #${id} dibatalkan`;
}

async function buyResaleTicket(user, tokenId) {
  const id = Number(tokenId);
  const listing = await getContract().listings(id);
  if (!listing.isListed) throw new Error("Tiket tidak sedang dijual ulang");

  const tx = await connect(user).buyResaleTicket(id, { value: listing.price });
  await tx.wait();
  return `Berhasil membeli Tiket Resale #${id} seharga ${ethers.formatEther(listing.price)} ${SYMBOL}`;
}

async function verifyTicketStatus(rawPayload, fallbackTokenId, fallbackOwner, checkerAddress = null) {
  const { tokenId, claimedOwner } = parseQrOrFields(rawPayload, fallbackTokenId, fallbackOwner);
  if (!Number.isInteger(tokenId) || tokenId <= 0) {
    throw new Error("Token ID tiket tidak valid");
  }
  if (!ethers.isAddress(claimedOwner)) {
    throw new Error("Alamat pemilik tiket tidak valid");
  }

  const contract = getContract();
  const result = await contract.verifyTicket(tokenId, claimedOwner);
  const eventId = Number(result.eventId);

  let eventName = "-";
  let canCheckIn = false;
  if (eventId > 0) {
    const rawEv = await contract.events(eventId);
    eventName = rawEv.name;
    if (checkerAddress && ethers.isAddress(checkerAddress)) {
      const isGk = await contract.isGatekeeper(eventId, checkerAddress);
      canCheckIn = isGk || rawEv.organizer.toLowerCase() === checkerAddress.toLowerCase();
    }
  }

  return {
    tokenId,
    claimedOwner,
    claimedOwnerLabel: who(claimedOwner),
    valid: Boolean(result.valid),
    eventId,
    eventName,
    currentOwner: result.currentOwner,
    currentOwnerLabel: who(result.currentOwner),
    isUsed: Boolean(result.isUsed),
    isListed: Boolean(result.isListed),
    canCheckIn,
  };
}

async function checkInTicket(user, rawPayload, fallbackTokenId, fallbackOwner) {
  const { tokenId, claimedOwner } = parseQrOrFields(rawPayload, fallbackTokenId, fallbackOwner);
  if (!Number.isInteger(tokenId) || tokenId <= 0) {
    throw new Error("Token ID tiket tidak valid");
  }
  if (!ethers.isAddress(claimedOwner)) {
    throw new Error("Alamat pemilik tiket tidak valid");
  }

  const tx = await connect(user).checkInTicket(tokenId, claimedOwner);
  await tx.wait();
  return `Check-in Tiket #${tokenId} berhasil — status tiket sekarang TERPAKAI permanen`;
}

async function withdraw(user) {
  const tx = await connect(user).withdraw();
  await tx.wait();
  return `Saldo pendapatan berhasil ditarik ke wallet ${short(user.address)}`;
}

module.exports = {
  provider,
  users,
  symbol: SYMBOL,
  chainId: CHAIN_ID,
  rpcUrl: RPC_URL,
  contractAddress: CONTRACT_ADDRESS,
  short,
  who,
  errText,
  formatBalance,
  getContract,
  getEventsCatalog,
  getResaleListings,
  getMyTickets,
  getTicketDetail,
  getOrganizerDashboard,
  createEvent,
  toggleEventStatus,
  setGatekeeper,
  buyTicket,
  listForResale,
  cancelResale,
  buyResaleTicket,
  verifyTicketStatus,
  checkInTicket,
  withdraw,
};
