// Список усіх акаунтів та дії адміна. Потрібен підписаний адмін-токен,
// який видає verify-code.js після підтвердження коду на пошті адміна.
const crypto = require("node:crypto");
const { getStore, wrapWeb, sealPass } = require("./_lib");

const ADMIN_EMAILS = [
  "kocuramikola2013@gmail.com",
  "spriteworld3@gmail.com",
  "informat7kocura@gmail.com",
];
const NICK_RE = /^[A-Za-z0-9_-]{3,20}$/;
const PASS_RE = /^[A-Za-z0-9!@#$%^&*()_+\-=\[\]{};':"|,.<>/?~`]{4,64}$/;
const ID_RE = /^usr_[A-Za-z0-9_]{5,60}$/;

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function verifyToken(token) {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) return false;
  const secret = process.env.SW_CODE_SECRET || "sw:" + apiKey;
  const parts = String(token || "").split(".");
  if (parts.length !== 2) return false;
  const expected = crypto.createHmac("sha256", secret).update("adm:" + parts[0]).digest("base64url");
  if (!safeEqual(parts[1], expected)) return false;
  try {
    const p = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    return p.r === "admin" && ADMIN_EMAILS.includes(p.e) && Date.now() < Number(p.x);
  } catch (_) {
    return false;
  }
}

const handler = async (req) => {
  if (req.method !== "POST") return json(405, { error: "Method Not Allowed" });

  let body;
  try {
    body = JSON.parse((await req.text()) || "{}");
  } catch (_) {
    return json(400, { error: "Bad JSON" });
  }

  if (!verifyToken(body.token)) return json(401, { error: "Admin login required" });

  const store = getStore({ name: "accounts", consistency: "strong" });

  if (body.action === "list") {
    const { blobs } = await store.list({ prefix: "u_" });
    const all = await store.getMany(blobs.map((b) => b.key));
    // паролі в адмінку не віддаються взагалі
    const users = all
      .filter((r) => r && !r.deleted && r.id)
      .map(({ password, override, ...r }) => r);
    return json(200, { ok: true, users });
  }

  const id = String(body.id || "");
  if (!ID_RE.test(id)) return json(400, { error: "Bad id" });
  const key = "u_" + id;

  if (body.action === "delete") {
    await store.setJSON(key, { id, deleted: true, updatedAt: new Date().toISOString() });
    return json(200, { ok: true });
  }

  if (body.action === "edit") {
    const cur = await store.get(key, { type: "json" });
    if (!cur || cur.deleted) return json(404, { error: "Account not found" });
    const override = Object.assign({}, cur.override || {});
    if (body.name !== undefined) {
      if (!NICK_RE.test(String(body.name))) return json(400, { error: "Bad nickname" });
      override.name = String(body.name);
      cur.name = override.name;
    }
    if (body.password !== undefined) {
      if (!PASS_RE.test(String(body.password))) return json(400, { error: "Bad password" });
      override.password = sealPass(body.password);
      cur.password = override.password;
    }
    cur.override = override;
    cur.updatedAt = new Date().toISOString();
    await store.setJSON(key, cur);
    return json(200, { ok: true });
  }

  if (body.action === "wallet") {
    const op = body.op || {};
    if (!/^op_[A-Za-z0-9_]{5,60}$/.test(String(op.id || ""))) return json(400, { error: "Bad op" });
    if (op.mode !== "all" && op.mode !== "amount") return json(400, { error: "Bad mode" });
    const usd = Number(op.usd);
    if (op.mode === "amount" && !(Number.isFinite(usd) && usd > 0 && usd <= 1e9)) return json(400, { error: "Bad amount" });
    const cur = await store.get(key, { type: "json" });
    if (!cur || cur.deleted) return json(404, { error: "Account not found" });
    const w = cur.wallet || { currency: "USD", usd: 0 };
    w.usd = op.mode === "all" ? 0 : Math.max(0, Number(w.usd || 0) - usd);
    cur.wallet = w; // lastOp не чіпаємо: браузер гравця застосує операцію один раз
    cur.override = Object.assign({}, cur.override || {}, {
      walletOp: { id: op.id, mode: op.mode, usd: op.mode === "all" ? 0 : usd },
    });
    cur.updatedAt = new Date().toISOString();
    await store.setJSON(key, cur);
    return json(200, { ok: true });
  }

  return json(400, { error: "Unknown action" });
};

module.exports = wrapWeb(handler);
