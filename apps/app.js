"use strict";

const express = require("express");
const fs = require("node:fs");
const path = require("node:path");
const ticketing = require("./services/ticketing");

const PORT = Number(process.env.PORT || 3000);
const VIEWS_DIR = path.resolve(__dirname, "views");

const app = express();
app.set("view engine", "ejs");
app.set("views", VIEWS_DIR);
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static(path.resolve(__dirname, "public")));

const readCookies = (req) =>
  Object.fromEntries(
    (req.headers.cookie || "")
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((pair) => {
        const idx = pair.indexOf("=");
        return idx === -1 ? [pair, ""] : [pair.slice(0, idx), decodeURIComponent(pair.slice(idx + 1))];
      })
  );

function sendViewOrJson(req, res, viewName, payload) {
  const viewFile = path.join(VIEWS_DIR, `${viewName}.ejs`);
  const wantsJson =
    req.query.format === "json" ||
    (req.headers.accept && req.headers.accept.includes("application/json") && !req.headers.accept.includes("text/html"));

  if (!wantsJson && fs.existsSync(viewFile)) {
    return res.render(viewName, payload);
  }
  return res.json({ view: viewName, ...res.locals, ...payload });
}

app.use(async (req, res, next) => {
  const cookies = readCookies(req);
  const idx = Number(cookies.uid);
  req.user = Number.isInteger(idx) && ticketing.users.find((u) => u.idx === idx) ? ticketing.users.find((u) => u.idx === idx) : null;

  Object.assign(res.locals, {
    me: req.user,
    balance: null,
    symbol: ticketing.symbol,
    who: ticketing.who,
    short: ticketing.short,
    currentPath: req.path,
    ok: req.query.ok || null,
    err: req.query.err || null,
  });

  if (req.user && req.path !== "/login") {
    try {
      res.locals.balance = ticketing.formatBalance(
        await ticketing.provider.getBalance(req.user.address)
      );
    } catch {
      // Tetap lanjut jika endpoint saldo sementara tidak dapat dihubungi
    }
  }
  next();
});

const requireLogin = (req, res, next) => {
  if (req.user) return next();
  if (req.path.startsWith("/api/") || (req.headers.accept && req.headers.accept.includes("application/json") && !req.headers.accept.includes("text/html"))) {
    return res.status(401).json({ error: "Silakan pilih akun demo di /login terlebih dahulu" });
  }
  return res.redirect("/login");
};

const act =
  (fn, back = () => "/") =>
  async (req, res) => {
    try {
      const message = await fn(req);
      if (req.headers.accept && req.headers.accept.includes("application/json") && !req.headers.accept.includes("text/html")) {
        return res.json({ ok: true, message });
      }
      return res.redirect(`${back(req)}?ok=${encodeURIComponent(message)}`);
    } catch (error) {
      const msg = ticketing.errText(error);
      if (req.headers.accept && req.headers.accept.includes("application/json") && !req.headers.accept.includes("text/html")) {
        return res.status(400).json({ ok: false, error: msg });
      }
      return res.redirect(`${back(req)}?err=${encodeURIComponent(msg)}`);
    }
  };

// ===== Health Check =====
app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    app: "AntiCaloTix",
    chainId: ticketing.chainId,
    symbol: ticketing.symbol,
    contractConfigured: Boolean(ticketing.contractAddress),
    usersCount: ticketing.users.length,
  });
});

// ===== Auth Demo (Cookie) =====
app.get("/login", (req, res) => {
  return sendViewOrJson(req, res, "login", { users: ticketing.users });
});

app.post("/login", (req, res) => {
  const idx = Number(req.body.uid);
  const found = Number.isInteger(idx) ? ticketing.users.find((u) => u.idx === idx) : null;
  if (!found) {
    if (req.headers.accept && req.headers.accept.includes("application/json") && !req.headers.accept.includes("text/html")) {
      return res.status(400).json({ ok: false, error: "Akun demo tidak valid" });
    }
    return res.redirect("/login?err=" + encodeURIComponent("Akun demo tidak valid"));
  }
  res.cookie("uid", String(found.idx), { httpOnly: true, sameSite: "lax" });
  if (req.headers.accept && req.headers.accept.includes("application/json") && !req.headers.accept.includes("text/html")) {
    return res.json({ ok: true, user: found });
  }
  return res.redirect("/");
});

app.get("/logout", (req, res) => {
  res.clearCookie("uid");
  return res.redirect("/login");
});

// ===== Katalog Event & Pembelian Primer =====
app.get("/", requireLogin, async (req, res) => {
  try {
    const events = await ticketing.getEventsCatalog(req.user.address);
    return sendViewOrJson(req, res, "index", { events });
  } catch (error) {
    return res.status(500).send("Gagal membaca data event: " + ticketing.errText(error));
  }
});

app.post(
  "/buy/:eventId",
  requireLogin,
  act((req) => ticketing.buyTicket(req.user, req.params.eventId), () => "/")
);

// ===== Pasar Fair Resale =====
app.get("/resale", requireLogin, async (req, res) => {
  try {
    const listings = await ticketing.getResaleListings();
    return sendViewOrJson(req, res, "resale", { listings });
  } catch (error) {
    return res.status(500).send("Gagal membaca daftar resale: " + ticketing.errText(error));
  }
});

app.post(
  "/resale/list/:tokenId",
  requireLogin,
  act((req) => ticketing.listForResale(req.user, req.params.tokenId, req.body.price), () => "/my-tickets")
);

app.post(
  "/resale/cancel/:tokenId",
  requireLogin,
  act(
    (req) => ticketing.cancelResale(req.user, req.params.tokenId),
    (req) => (req.body.from === "resale" ? "/resale" : "/my-tickets")
  )
);

app.post(
  "/resale/buy/:tokenId",
  requireLogin,
  act((req) => ticketing.buyResaleTicket(req.user, req.params.tokenId), () => "/resale")
);

// ===== Tiket Saya & Detail Tiket =====
app.get("/my-tickets", requireLogin, async (req, res) => {
  try {
    const tickets = await ticketing.getMyTickets(req.user.address);
    return sendViewOrJson(req, res, "my-tickets", { tickets });
  } catch (error) {
    return res.status(500).send("Gagal membaca koleksi tiket: " + ticketing.errText(error));
  }
});

app.get("/ticket/:id", requireLogin, async (req, res) => {
  try {
    const detail = await ticketing.getTicketDetail(req.params.id);
    return sendViewOrJson(req, res, "ticket-detail", detail);
  } catch (error) {
    return res.status(404).send("Tiket tidak ditemukan: " + ticketing.errText(error));
  }
});

// ===== Dashboard Organizer =====
app.get("/organizer", requireLogin, async (req, res) => {
  try {
    const dashboard = await ticketing.getOrganizerDashboard(req.user.address);
    return sendViewOrJson(req, res, "organizer", {
      ...dashboard,
      users: ticketing.users,
    });
  } catch (error) {
    return res.status(500).send("Gagal membuka dashboard organizer: " + ticketing.errText(error));
  }
});

app.post(
  "/events",
  requireLogin,
  act((req) => ticketing.createEvent(req.user, req.body), () => "/organizer")
);

app.post(
  "/events/:id/toggle",
  requireLogin,
  act((req) => ticketing.toggleEventStatus(req.user, req.params.id), () => "/organizer")
);

app.post(
  "/events/:id/gatekeeper",
  requireLogin,
  act(
    (req) => ticketing.setGatekeeper(req.user, req.params.id, req.body.gatekeeper, req.body.status ?? "true"),
    () => "/organizer"
  )
);

app.post(
  "/organizer/withdraw",
  requireLogin,
  act((req) => ticketing.withdraw(req.user), () => "/organizer")
);

// ===== Verifikasi & Check-In Gatekeeper =====
app.get("/gatekeeper", requireLogin, async (req, res) => {
  let verification = null;
  let verifyError = null;
  if (req.query.qrPayload || (req.query.tokenId && req.query.owner)) {
    try {
      verification = await ticketing.verifyTicketStatus(
        req.query.qrPayload,
        req.query.tokenId,
        req.query.owner,
        req.user.address
      );
    } catch (error) {
      verifyError = ticketing.errText(error);
    }
  }
  return sendViewOrJson(req, res, "gatekeeper", {
    verification,
    verifyError,
    queryInput: {
      qrPayload: req.query.qrPayload || "",
      tokenId: req.query.tokenId || "",
      owner: req.query.owner || "",
    },
  });
});

app.post(
  "/gatekeeper/verify",
  requireLogin,
  async (req, res) => {
    try {
      const verification = await ticketing.verifyTicketStatus(
        req.body.qrPayload,
        req.body.tokenId,
        req.body.owner,
        req.user.address
      );
      if (req.headers.accept && req.headers.accept.includes("application/json") && !req.headers.accept.includes("text/html")) {
        return res.json({ ok: true, verification });
      }
      return sendViewOrJson(req, res, "gatekeeper", {
        verification,
        verifyError: null,
        queryInput: {
          qrPayload: req.body.qrPayload || "",
          tokenId: req.body.tokenId || "",
          owner: req.body.owner || "",
        },
      });
    } catch (error) {
      const msg = ticketing.errText(error);
      if (req.headers.accept && req.headers.accept.includes("application/json") && !req.headers.accept.includes("text/html")) {
        return res.status(400).json({ ok: false, error: msg });
      }
      return res.redirect(`/gatekeeper?err=${encodeURIComponent(msg)}`);
    }
  }
);

app.post(
  "/gatekeeper/checkin",
  requireLogin,
  act(
    (req) => ticketing.checkInTicket(req.user, req.body.qrPayload, req.body.tokenId, req.body.owner),
    () => "/gatekeeper"
  )
);

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`AntiCaloTix server berjalan di http://localhost:${PORT}`);
  });
}

module.exports = app;
