// api/links.js
import { put, list } from "@vercel/blob";

const FILE_ALL = "links/links.json"; // publiska pilnā vēsture
const FILE_INBOX = "links/inbox.json"; // šodienas "inbox" kopsavilkumam

export const config = { runtime: "edge" };

async function loadBlob(path, token) {
  const items = await list({ prefix: path, token });
  const found = items.blobs.find((b) => b.pathname === path);
  if (!found) return [];
  const res = await fetch(found.url, { cache: "no-store" });
  return res.ok ? await res.json() : [];
}
async function saveBlob(path, data, token) {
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
function bad(msg, code = 400) {
  return new Response(msg, { status: code });
}

const ALLOWED = [
  "makerworld.com",
  "www.makerworld.com",
  "www.printables.com",
  "thingiverse.com",
  "cults3d.com",
  "www.crealitycloud.com",
  "thangs.com",
  "www.myminifactory.com",
  "myminifactory.com",
];

// --- Telegram notify (optional) ---
async function notifyTelegram(text, token, chatId) {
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
  if (!RW) return bad("Missing BLOB_READ_WRITE_TOKEN");

  const TGT = process.env.TELEGRAM_BOT_TOKEN || "";
  const TGC = process.env.TELEGRAM_CHAT_ID || "";

  if (req.method === "GET") {
    const data = await loadBlob(FILE_ALL, RW);
    data.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return ok(data);
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null);
    const url = (body?.url || "").trim();
    try {
      new URL(url);
    } catch {
      return bad("Invalid URL", 400);
    }
    if (!ALLOWED.some((d) => new URL(url).hostname.endsWith(d)))
      return bad("Domain not allowed", 400);

    // load current
    const all = await loadBlob(FILE_ALL, RW);
    const inbox = await loadBlob(FILE_INBOX, RW);

    const rec = { id: crypto.randomUUID(), url, createdAt: Date.now() };
    all.push(rec);
    inbox.push(rec);

    await saveBlob(FILE_ALL, all, RW);
    await saveBlob(FILE_INBOX, inbox, RW);

    // instant phone ping (Telegram)
    await notifyTelegram(`🆕 New STL link:\n${url}`, TGT, TGC);

    return ok({ ok: true, id: rec.id });
  }

  if (req.method === "DELETE") {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) return bad("Missing id", 400);

    const all = await loadBlob(FILE_ALL, RW);
    const inbox = await loadBlob(FILE_INBOX, RW);

    const nextAll = all.filter((x) => x.id !== id);
    const nextInbox = inbox.filter((x) => x.id !== id);

    await saveBlob(FILE_ALL, nextAll, RW);
    await saveBlob(FILE_INBOX, nextInbox, RW);

    return ok({ ok: true });
  }

  return bad("Method not allowed", 405);
}
