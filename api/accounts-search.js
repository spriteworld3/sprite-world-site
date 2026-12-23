// Публічний пошук гравців по ніку (для Home / Profile). Віддає ТІЛЬКИ публічні дані:
// без пошти і пароля.
const { getStore, wrapWeb } = require("./_lib");

const ADMIN_EMAILS = [
  "kocuramikola2013@gmail.com",
  "spriteworld3@gmail.com",
  "informat7kocura@gmail.com",
];
const POINTS = { sprite: 1, elite: 2, legend: 4, king: 8, overlord: 16 };
const WIN_BONUS = 5;

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

function points(u) {
  const upg = u.upgrader || {};
  const inv = Array.isArray(upg.inventory) ? upg.inventory : [];
  let p = 0;
  inv.forEach((id) => { p += POINTS[id] || 0; });
  return p + (Number(upg.winsCount) || 0) * WIN_BONUS;
}

const handler = async (req) => {
  if (req.method !== "POST") return json(405, { error: "Method Not Allowed" });

  let body;
  try {
    body = JSON.parse((await req.text()) || "{}");
  } catch (_) {
    return json(400, { error: "Bad JSON" });
  }

  // чи зайнятий нік іншим гравцем (пошта в відповідь не потрапляє)
  if (body.taken) {
    const nick = String(body.taken).trim().toLowerCase();
    const mine = String(body.email || "").trim().toLowerCase();
    const db = getStore({ name: "accounts" });
    const { blobs } = await db.list({ prefix: "u_" });
    const users = await db.getMany(blobs.map((b) => b.key));
    const taken = users.some((u) => u && !u.deleted && String(u.name).toLowerCase() === nick && u.email !== mine);
    return json(200, { ok: true, taken });
  }

  const q = String(body.q || "").trim().toLowerCase().slice(0, 20);
  if (!q || !/^[a-z0-9_-]+$/.test(q)) return json(200, { ok: true, players: [] });

  const store = getStore({ name: "accounts", consistency: "strong" });
  const { blobs } = await store.list({ prefix: "u_" });
  const all = (await store.getMany(blobs.map((b) => b.key)))
    .filter((r) => r && !r.deleted && r.name);

  const scored = [];
  all.forEach((u) => {
    const n = String(u.name).toLowerCase();
    if (!n.includes(q)) return;
    scored.push({ rank: n === q ? 0 : n.startsWith(q) ? 1 : 2, n, u });
  });
  scored.sort((a, b) => a.rank - b.rank || a.n.localeCompare(b.n));

  const players = scored.slice(0, 6).map(({ u }) => {
    const upg = u.upgrader || {};
    const inv = Array.isArray(upg.inventory) ? upg.inventory : [];
    const pts = points(u);
    return {
      name: u.name,
      rating: pts,
      ratingPlace: all.filter((x) => x.id !== u.id && points(x) > pts).length + 1,
      createdAt: u.createdAt || null,
      isOwner: ADMIN_EMAILS.includes(String(u.email || "").toLowerCase()),
      inventory: inv,
      inventoryCount: inv.length,
      spinsCount: Number(upg.spinsCount) || 0,
      winsCount: Number(upg.winsCount) || 0,
    };
  });

  return json(200, { ok: true, players });
};

module.exports = wrapWeb(handler);
