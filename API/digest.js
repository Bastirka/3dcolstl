// api/digest.js
import { put, list } from "@vercel/blob";

export const config = { runtime: "edge" };

const FILE_ALL = "links/links.json";
const FILE_INBOX = "links/inbox.json";
const ARCHIVE_DIR = "links/archive/";

async function load(path, token) {
  const items = await list({ prefix: path, token });
  const found = items.blobs.find((b) => b.pathname === path);
  if (!found) return [];
  const res = await fetch(found.url, { cache: "no-store" });
  return res.ok ? await res.json() : [];
}
async function save(path, data, token) {
  await put(path, JSON.stringify(data, null, 2), {
    access: "public",
    token,
    contentType: "application/json",
    addRandomSuffix: false,
  });
}
function ok(body) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

// Telegram
async function notify(text, token, chatId) {
  if (!token || !chatId) return;
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
    }),
  });
}

export default async function handler(req) {
  const RW = process.env.BLOB_READ_WRITE_TOKEN;
  const TGT = process.env.TELEGRAM_BOT_TOKEN || "";
  const TGC = process.env.TELEGRAM_CHAT_ID || "";
  if (!RW) return new Response("Missing BLOB token", { status: 500 });

  // Palaists katru stundu ar cron; sūtīt tikai ja Rīgas laiks ir 20:00
  const now = new Date();
  // Aprēķinām Rīgas lokālo stundu, izmantojot "Europe/Riga"
  const rigaHour = Number(
    now.toLocaleString("en-GB", {
      hour: "2-digit",
      hour12: false,
      timeZone: "Europe/Riga",
    })
  );
  if (rigaHour !== 20) return ok({ skipped: true, rigaHour });

  const inbox = await load(FILE_INBOX, RW);
  if (!inbox.length) return ok({ sent: false, reason: "inbox empty" });

  // Uzbūvējam ziņu
  const lines = inbox
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    .map(
      (x) =>
        `• ${new Date(x.createdAt).toLocaleTimeString("lv-LV", {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Europe/Riga",
        })} – ${x.url}`
    );
  const header = `📦 STL links — daily digest (Riga 20:00)\n${new Date().toLocaleDateString(
    "lv-LV",
    { timeZone: "Europe/Riga" }
  )}`;
  const text = `${header}\n\n${lines.join("\n")}`;

  await notify(text, TGT, TGC);

  // Arhivējam un iztukšojam inbox
  const stamp = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  const archivePath = `${ARCHIVE_DIR}${stamp}.json`;
  await save(archivePath, inbox, RW);
  await save(FILE_INBOX, [], RW);

  return ok({ sent: true, count: inbox.length, archive: archivePath });
}
