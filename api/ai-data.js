// Збереження чатів і налаштувань Sprite World AI в акаунті (Upstash Redis),
// щоб вони були однакові на всіх пристроях. Доступ — за id акаунта + паролем
// (акаунти потрапляють у сховище "accounts" через accounts-sync).
const crypto = require("node:crypto");
const { getStore, wrapWeb, openPass } = require("./_lib");

const MAX_BYTES = 4000000;

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}


const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$/;

// Знаходимо акаунти за поштою (індекс e_<пошта> веде accounts-sync) і звіряємо пароль:
// так один і той самий акаунт (у тому числі через Google) працює на різних пристроях.
async function verifyByEmail(accounts, email, password) {
  const em = String(email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(em) || em.length > 120) return { status: 400, error: "Bad email" };
  const idx = await accounts.get("e_" + em, { type: "json" });
  const ids = idx && Array.isArray(idx.ids) ? idx.ids.slice(0, 20) : [];
  if (!ids.length) return { status: 404, error: "Account not found yet" };
  let found = false;
  for (const id of ids) {
    const acc = await accounts.get("u_" + id, { type: "json" });
    if (!acc || acc.deleted) continue;
    found = true;
    if (safeEqual(openPass(acc.password), password || "")) return { ok: true, email: em };
  }
  return found ? { status: 401, error: "Wrong password" } : { status: 404, error: "Account not found yet" };
}

function mergeData(a, b) {
  const deleted = Object.assign({}, a.deleted || {}, b.deleted || {});
  Object.keys(b.deleted || {}).forEach((k) => {
    deleted[k] = Math.max(Number((a.deleted || {})[k]) || 0, Number(b.deleted[k]) || 0);
  });
  const byId = new Map();
  [...(a.chats || []), ...(b.chats || [])].forEach((c) => {
    if (!c || typeof c.id !== "string") return;
    const cur = byId.get(c.id);
    if (!cur || (Number(c.updated) || 0) > (Number(cur.updated) || 0)) byId.set(c.id, c);
  });
  const chats = [];
  byId.forEach((c) => {
    if ((Number(deleted[c.id]) || 0) >= (Number(c.updated) || 0) && deleted[c.id]) return;
    chats.push(c);
  });
  chats.sort((x, y) => (Number(y.updated) || 0) - (Number(x.updated) || 0));
  const sa = a.settings || null;
  const sb = b.settings || null;
  const settings = !sa ? sb : !sb ? sa : (Number(sb.updated) || 0) >= (Number(sa.updated) || 0) ? sb : sa;
  return { chats: chats.slice(0, 300), settings, deleted };
}

const handler = async (req) => {
  if (req.method !== "POST") return json(405, { error: "Method Not Allowed" });

  let body;
  try {
    const text = await req.text();
    if (text.length > 4400000) return json(413, { error: "Too large" });
    body = JSON.parse(text || "{}");
  } catch (_) {
    return json(400, { error: "Bad JSON" });
  }

  const accounts = getStore({ name: "accounts", consistency: "strong" });
  const auth = await verifyByEmail(accounts, body.email, body.password);
  if (!auth.ok) return json(auth.status, { error: auth.error });

  const store = getStore({ name: "ai-data", consistency: "strong" });
  const key = "d_" + crypto.createHash("sha256").update(auth.email).digest("hex").slice(0, 40);
  const stored = (await store.get(key, { type: "json" })) || { chats: [], settings: null, deleted: {} };

  if (body.action === "load") return json(200, { ok: true, data: stored });

  if (body.action === "sync") {
    const inc = body.data && typeof body.data === "object" ? body.data : {};
    const merged = mergeData(stored, {
      chats: Array.isArray(inc.chats) ? inc.chats.slice(0, 300) : [],
      settings: inc.settings && typeof inc.settings === "object" ? inc.settings : null,
      deleted: inc.deleted && typeof inc.deleted === "object" ? inc.deleted : {},
    });
    const out = JSON.stringify(merged);
    if (out.length > MAX_BYTES) {
      while (merged.chats.length > 1 && JSON.stringify(merged).length > MAX_BYTES) merged.chats.pop();
    }
    await store.setJSON(key, merged);
    return json(200, { ok: true, data: merged });
  }

  return json(400, { error: "Unknown action" });
};

module.exports = wrapWeb(handler);
