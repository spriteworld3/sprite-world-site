// Приймає акаунти з браузерів гравців і зберігає їх у спільному сховищі (Upstash Redis),
// щоб адмін-панель бачила ВСІХ гравців, а не лише тих, що лежать в одному браузері.
const { getStore, wrapWeb, sealPass, openPass } = require("./_lib");

const NICK_RE = /^[A-Za-z0-9_-]{3,20}$/;
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@(gmail\.com|spriteworld\.local)$/i;
const ID_RE = /^usr_[A-Za-z0-9_]{5,60}$/;
const RANKS = ["sprite", "elite", "legend", "king", "overlord"];

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), 1e9) : 0;
}

function cleanWallet(w) {
  const out = { currency: "USD", usd: 0, lastOp: "" };
  if (w && typeof w === "object") {
    if (typeof w.lastOp === "string" && /^op_[A-Za-z0-9_]{5,60}$/.test(w.lastOp)) out.lastOp = w.lastOp;
    if (["USD", "HRN", "RUB"].includes(w.currency)) out.currency = w.currency;
    const n = Number(w.usd);
    out.usd = Number.isFinite(n) && n > 0 ? Math.min(n, 1e9) : 0;
  }
  return out;
}

const handler = async (req) => {
  if (req.method !== "POST") return json(405, { error: "Method Not Allowed" });

  let body;
  try {
    const text = await req.text();
    if (text.length > 200000) return json(413, { error: "Too large" });
    body = JSON.parse(text || "{}");
  } catch (_) {
    return json(400, { error: "Bad JSON" });
  }

  const store = getStore({ name: "accounts", consistency: "strong" });

  // Гравець сам видалив акаунт: потрібен його id + пароль
  if (body.removeSelf && typeof body.removeSelf === "object") {
    const { id, password } = body.removeSelf;
    if (!ID_RE.test(String(id || ""))) return json(400, { error: "Bad id" });
    const cur = await store.get("u_" + id, { type: "json" });
    if (cur && !cur.deleted && openPass(cur.password) === String(password || "")) {
      await store.delete("u_" + id);
    }
    return json(200, { ok: true });
  }

  const users = Array.isArray(body.users) ? body.users.slice(0, 20) : [];
  const results = {};

  for (const u of users) {
    if (!u || !ID_RE.test(String(u.id || ""))) continue;
    const name = String(u.name || "").trim();
    const email = String(u.email || "").trim().toLowerCase();
    const password = String(u.password || "");
    if (!NICK_RE.test(name) || !EMAIL_RE.test(email)) continue;
    if (password.length < 4 || password.length > 64) continue;

    const key = "u_" + u.id;
    const cur = await store.get(key, { type: "json" });

    // Адмін видалив акаунт — у браузері гравця його теж приберуть
    if (cur && cur.deleted) {
      results[u.id] = { deleted: true };
      continue;
    }

    const upg = u.upgrader || {};
    const inventory = (Array.isArray(upg.inventory) ? upg.inventory : [])
      .filter((r) => RANKS.includes(r))
      .slice(0, 500);

    const rec = {
      id: u.id,
      name,
      email,
      password,
      createdAt: typeof u.createdAt === "string" ? u.createdAt.slice(0, 40) : null,
      upgrader: {
        inventory,
        spinsCount: num(upg.spinsCount),
        winsCount: num(upg.winsCount),
      },
      wallet: cleanWallet(u.wallet),
      updatedAt: new Date().toISOString(),
    };

    // Адмін міняв нік/пароль — віддаємо браузеру гравця, щоб він застосував
    if (cur && cur.override) {
      const ov = { ...cur.override };
      if (ov.password) ov.password = openPass(ov.password);
      results[u.id] = { override: ov };
      const op = cur.override.walletOp;
      if (op && op.id && rec.wallet.lastOp !== op.id) {
        rec.wallet.usd = op.mode === "all" ? 0 : Math.max(0, rec.wallet.usd - (Number(op.usd) || 0));
        rec.wallet.lastOp = op.id;
      }
      if (cur.override.name) rec.name = cur.override.name;
      if (cur.override.password) rec.password = openPass(cur.override.password);
    }

    rec.password = sealPass(rec.password);
    await store.setJSON(key, rec);

    // індекс "пошта → id акаунтів" (потрібен для ШІ: той самий акаунт на різних пристроях)
    const ikey = "e_" + email;
    const idx = (await store.get(ikey, { type: "json" })) || { ids: [] };
    if (!idx.ids.includes(u.id)) {
      idx.ids = idx.ids.concat(u.id).slice(-20);
      await store.setJSON(ikey, idx);
    }
  }

  return json(200, { ok: true, results });
};

module.exports = wrapWeb(handler);
