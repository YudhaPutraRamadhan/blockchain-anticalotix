"use strict";

const fs = require("node:fs");
const path = require("node:path");

const DATA_PATH = path.resolve(__dirname, "..", "..", "data", "events.json");

function ensureStore() {
  const dir = path.dirname(DATA_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(DATA_PATH)) {
    fs.writeFileSync(DATA_PATH, "{}\n", "utf8");
  }
}

function readAllMeta() {
  ensureStore();
  try {
    const raw = fs.readFileSync(DATA_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function getEventMeta(eventId) {
  const all = readAllMeta();
  return all[String(eventId)] || {
    date: "-",
    time: "-",
    location: "Lokasi belum diatur",
    description: "",
    poster: "",
  };
}

function upsertEventMeta(eventId, meta) {
  const all = readAllMeta();
  all[String(eventId)] = {
    date: String(meta?.date || "-").trim(),
    time: String(meta?.time || "-").trim(),
    location: String(meta?.location || "Lokasi belum diatur").trim(),
    description: String(meta?.description || "").trim(),
    poster: String(meta?.poster || "").trim(),
  };
  ensureStore();
  fs.writeFileSync(DATA_PATH, JSON.stringify(all, null, 2) + "\n", "utf8");
  return all[String(eventId)];
}

module.exports = {
  DATA_PATH,
  readAllMeta,
  getEventMeta,
  upsertEventMeta,
};
