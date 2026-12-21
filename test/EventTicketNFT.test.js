import { expect } from "chai";
import { ethers } from "ethers";
import fs from "node:fs";
import path from "node:path";

async function expectRevert(fnOrPromise, expectedReason) {
  let failed = false;
  try {
    const res = typeof fnOrPromise === "function" ? await fnOrPromise() : await fnOrPromise;
    if (res && typeof res.wait === "function") {
      await res.wait();
    }
  } catch (err) {
    failed = true;
    const msg = err?.reason || err?.shortMessage || err?.message || "";
    if (expectedReason) {
      if (msg.includes("missing revert data")) {
        // Beberapa node/proxy DevNet tidak mengembalikan payload revert pada estimateGas;
        // pastikan setidaknya transaksi benar-benar ditolak (CALL_EXCEPTION).
        expect(err?.code).to.equal("CALL_EXCEPTION");
      } else {
        expect(msg).to.include(expectedReason);
      }
    }
  }
  expect(failed, `Seharusnya revert dengan alasan: "${expectedReason}"`).to.equal(true);
}

describe("EventTicketNFT — Pengujian Aturan Anti-Calo & Siklus Tiket (TC-01 s.d. TC-10)", function () {
  this.timeout(60000);

  let provider;
  let organizer;
  let gatekeeper;
  let buyer1;
  let buyer2;
  let contract;

  const PRICE = ethers.parseEther("2");
  const MAX_RESALE = ethers.parseEther("2.2");
  const ROYALTY_BPS = 500n; // 5%

  before(async function () {
    const rpcUrl = process.env.CMU_RPC_URL || "http://127.0.0.1:8555";
    provider = new ethers.JsonRpcProvider(rpcUrl, undefined, {
      cacheTimeout: -1,
      staticNetwork: true,
    });

    const pk = process.env.PRIVATE_KEY;
    if (!pk) {
      throw new Error("PRIVATE_KEY tidak tersedia dari environment cmu test.");
    }

    organizer = new ethers.Wallet(pk, provider);
    gatekeeper = ethers.Wallet.createRandom().connect(provider);
    buyer1 = ethers.Wallet.createRandom().connect(provider);
    buyer2 = ethers.Wallet.createRandom().connect(provider);

    // Kirim saldo gas & transaksi ke wallet uji secara berurutan (menghindari nonce collision)
    const fundAmount = ethers.parseEther("20");
    for (const w of [gatekeeper, buyer1, buyer2]) {
      const tx = await organizer.sendTransaction({ to: w.address, value: fundAmount });
      await tx.wait();
    }

    const artifactPath = path.resolve("artifacts", "EventTicketNFT.json");
    const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
    const factory = new ethers.ContractFactory(artifact.abi, artifact.evm.bytecode.object, organizer);
    contract = await factory.deploy();
    await contract.waitForDeployment();
  });

  it("TC-01: Validasi input createEvent dan pembuatan event berbayar dengan aturan anti-calo", async function () {
    await expectRevert(
      contract.createEvent("Event Gratis", 0n, 5n, 2n, MAX_RESALE, ROYALTY_BPS),
      "Harga tiket harus > 0"
    );
    await expectRevert(
      contract.createEvent("Resale Terlalu Murah", PRICE, 5n, 2n, ethers.parseEther("1"), ROYALTY_BPS),
      "Batas resale harus >= harga asli"
    );
    await expectRevert(
      contract.createEvent("Royalti Kebesaran", PRICE, 5n, 2n, MAX_RESALE, 1500n),
      "Royalti maksimal 10%"
    );

    const tx = await contract.createEvent("Konser Anti-Calo UMY", PRICE, 5n, 2n, MAX_RESALE, ROYALTY_BPS);
    await tx.wait();

    const allEvents = await contract.getAllEvents();
    expect(allEvents.length).to.equal(1);
    expect(allEvents[0].id).to.equal(1n);
    expect(allEvents[0].name).to.equal("Konser Anti-Calo UMY");
    expect(allEvents[0].price).to.equal(PRICE);
    expect(allEvents[0].maxSupply).to.equal(5n);
    expect(allEvents[0].maxPerWallet).to.equal(2n);
    expect(allEvents[0].maxResalePrice).to.equal(MAX_RESALE);
    expect(allEvents[0].isActive).to.equal(true);
  });

  it("TC-02: Organizer menunjuk Gatekeeper resmi & menolak akun non-organizer", async function () {
    await expectRevert(
      contract.connect(buyer1).setGatekeeper(1n, gatekeeper.address, true),
      "Hanya organizer event"
    );

    const tx = await contract.setGatekeeper(1n, gatekeeper.address, true);
    await tx.wait();

    expect(await contract.isGatekeeper(1n, gatekeeper.address)).to.equal(true);
  });

  it("TC-03: Buyer 1 berhasil membeli 2 tiket primer (minting + riwayat MINT)", async function () {
    await expectRevert(
      contract.connect(buyer1).buyTicket(1n, { value: ethers.parseEther("1") }),
      "Nominal pembayaran harus sesuai harga tiket"
    );

    const tx1 = await contract.connect(buyer1).buyTicket(1n, { value: PRICE });
    await tx1.wait();
    const tx2 = await contract.connect(buyer1).buyTicket(1n, { value: PRICE });
    await tx2.wait();

    const ev = await contract.events(1n);
    expect(ev.mintedCount).to.equal(2n);
    expect(await contract.boughtCount(1n, buyer1.address)).to.equal(2n);
    expect(await contract.activeOwnedCount(1n, buyer1.address)).to.equal(2n);

    const owned = await contract.getTicketsByOwner(buyer1.address);
    expect(owned.length).to.equal(2);
    expect(owned[0].tokenId).to.equal(1n);
    expect(owned[1].tokenId).to.equal(2n);

    const history = await contract.getTicketHistory(1n);
    expect(history.length).to.equal(1);
    expect(history[0].action).to.equal(0n); // MINT
    expect(history[0].to).to.equal(buyer1.address);
  });

  it("TC-04: Penolakan pembelian tiket ke-3 oleh Buyer 1 (anti-borong maxPerWallet)", async function () {
    await expectRevert(
      contract.connect(buyer1).buyTicket(1n, { value: PRICE }),
      "Melebihi batas beli primer per wallet"
    );
  });

  it("TC-05: Penolakan listing resale melebihi maxResalePrice (anti-goreng harga)", async function () {
    const overpriced = ethers.parseEther("5");
    await expectRevert(
      contract.connect(buyer1).listForResale(1n, overpriced),
      "Harga melebihi batas anti-calo"
    );
    await expectRevert(
      contract.connect(buyer2).listForResale(1n, PRICE),
      "Bukan pemilik tiket"
    );
  });

  it("TC-06: Fair Resale berhasil memindahkan NFT, membagi royalti 5%, dan mencatat riwayat RESALE", async function () {
    const listTx = await contract.connect(buyer1).listForResale(1n, MAX_RESALE);
    await listTx.wait();

    const [listedTickets, listingDetails] = await contract.getAllResaleListings();
    expect(listedTickets.length).to.equal(1);
    expect(listedTickets[0].tokenId).to.equal(1n);
    expect(listingDetails[0].price).to.equal(MAX_RESALE);

    // Pemilik tidak boleh membeli tiketnya sendiri
    await expectRevert(
      contract.connect(buyer1).buyResaleTicket(1n, { value: MAX_RESALE }),
      "Tidak boleh membeli tiket milik sendiri"
    );

    const buyer1BalBefore = await provider.getBalance(buyer1.address);
    const pendingBefore = await contract.pendingWithdrawals(organizer.address);

    const buyResaleTx = await contract.connect(buyer2).buyResaleTicket(1n, { value: MAX_RESALE });
    await buyResaleTx.wait();

    const expectedRoyalty = (MAX_RESALE * ROYALTY_BPS) / 10000n; // 0.11 CMU
    const expectedSellerProceeds = MAX_RESALE - expectedRoyalty; // 2.09 CMU

    const buyer1BalAfter = await provider.getBalance(buyer1.address);
    const pendingAfter = await contract.pendingWithdrawals(organizer.address);

    expect(buyer1BalAfter - buyer1BalBefore).to.equal(expectedSellerProceeds);
    expect(pendingAfter - pendingBefore).to.equal(expectedRoyalty);

    const t1 = await contract.tickets(1n);
    expect(t1.owner).to.equal(buyer2.address);

    const l1 = await contract.listings(1n);
    expect(l1.isListed).to.equal(false);

    expect(await contract.activeOwnedCount(1n, buyer1.address)).to.equal(1n);
    expect(await contract.activeOwnedCount(1n, buyer2.address)).to.equal(1n);

    const history = await contract.getTicketHistory(1n);
    expect(history.length).to.equal(2);
    expect(history[1].action).to.equal(1n); // RESALE
    expect(history[1].from).to.equal(buyer1.address);
    expect(history[1].to).to.equal(buyer2.address);
    expect(history[1].price).to.equal(MAX_RESALE);

    // Buyer 1 tetap tidak boleh membeli primer lagi setelah jual resale (anti beli-jual-beli terus)
    await expectRevert(
      contract.connect(buyer1).buyTicket(1n, { value: PRICE }),
      "Melebihi batas beli primer per wallet"
    );
  });

  it("Tambahan: Buyer 1 bisa cancelResale & Buyer 2 dibatasi activeOwnedCount pada resale", async function () {
    const listTx = await contract.connect(buyer1).listForResale(2n, PRICE);
    await listTx.wait();
    const cancelTx = await contract.connect(buyer1).cancelResale(2n);
    await cancelTx.wait();

    const l2 = await contract.listings(2n);
    expect(l2.isListed).to.equal(false);

    // Buyer 2 (sudah punya 1 tiket resale) beli 1 tiket primer -> total aktif = 2 (batas maxPerWallet)
    const tx = await contract.connect(buyer2).buyTicket(1n, { value: PRICE });
    await tx.wait();
    expect(await contract.activeOwnedCount(1n, buyer2.address)).to.equal(2n);

    // Buyer 1 list tiket #2 lagi, Buyer 2 coba beli -> ditolak karena activeOwnedCount == 2
    const relistTx = await contract.connect(buyer1).listForResale(2n, PRICE);
    await relistTx.wait();
    await expectRevert(
      contract.connect(buyer2).buyResaleTicket(2n, { value: PRICE }),
      "Melebihi batas kepemilikan per wallet"
    );

    // Rapikan listing agar state bersih
    const cancelTx2 = await contract.connect(buyer1).cancelResale(2n);
    await cancelTx2.wait();
  });

  it("TC-07: Gatekeeper memverifikasi dan mengeksekusi check-in permanen", async function () {
    const preVerify = await contract.verifyTicket(1n, buyer2.address);
    expect(preVerify.valid).to.equal(true);
    expect(preVerify.isUsed).to.equal(false);

    const tx = await contract.connect(gatekeeper).checkInTicket(1n, buyer2.address);
    await tx.wait();

    const t1 = await contract.tickets(1n);
    expect(t1.isUsed).to.equal(true);

    const postVerify = await contract.verifyTicket(1n, buyer2.address);
    expect(postVerify.valid).to.equal(false);
    expect(postVerify.isUsed).to.equal(true);

    const history = await contract.getTicketHistory(1n);
    expect(history.length).to.equal(3);
    expect(history[2].action).to.equal(2n); // CHECKIN
  });

  it("TC-08: Penolakan double check-in dan penolakan resale tiket yang sudah dipakai", async function () {
    await expectRevert(
      contract.connect(gatekeeper).checkInTicket(1n, buyer2.address),
      "Tiket sudah pernah check-in"
    );
    await expectRevert(
      contract.connect(buyer2).listForResale(1n, PRICE),
      "Tiket sudah dipakai check-in"
    );
  });

  it("TC-09: Penolakan akses RBAC oleh akun yang tidak berwenang", async function () {
    await expectRevert(
      contract.connect(buyer1).checkInTicket(2n, buyer1.address),
      "Hanya gatekeeper atau organizer"
    );
    await expectRevert(
      contract.connect(buyer1).toggleEventStatus(1n),
      "Hanya organizer event"
    );
    await expectRevert(
      contract.connect(buyer1).withdraw(),
      "Tidak ada saldo untuk ditarik"
    );
  });

  it("TC-10: Organizer menarik saldo penjualan primer + royalti resale lewat withdraw()", async function () {
    // 3 tiket primer (3 * 2 CMU = 6 CMU) + 1 resale royalti (0.11 CMU) = 6.11 CMU
    const expectedTotal = PRICE * 3n + (MAX_RESALE * ROYALTY_BPS) / 10000n;
    const pending = await contract.pendingWithdrawals(organizer.address);
    expect(pending).to.equal(expectedTotal);

    const orgBalBefore = await provider.getBalance(organizer.address);
    const tx = await contract.withdraw();
    const receipt = await tx.wait();
    const gasCost = receipt.gasUsed * receipt.gasPrice;
    const orgBalAfter = await provider.getBalance(organizer.address);

    expect(await contract.pendingWithdrawals(organizer.address)).to.equal(0n);
    expect(orgBalAfter - orgBalBefore + gasCost).to.equal(expectedTotal);
  });
});
