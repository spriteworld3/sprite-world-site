// Сброс пароля по ссылке из письма. Ссылка одноразовая и живёт 30 минут.
const crypto = require("node:crypto");
const { getStore, wrapWeb, sealPass } = require("./_lib");

const TTL = 30 * 60 * 1000;
const PASS_RE = /^[A-Za-z0-9!@#$%^&*()_+\-=\[\]{};':"|,.<>/?~`]{4,64}$/;
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const hash = (t) => crypto.createHash("sha256").update(t).digest("hex");

// koc.......la@gmail.com
function mask(email) {
  const [name, domain] = email.split("@");
  const short = name.length > 5 ? name.slice(0, 3) + "......." + name.slice(-2) : name.slice(0, 1) + ".......";
  return short + "@" + domain;
}

// почты всех аккаунтов с таким ником (на сервере ник может повторяться)
async function emailsByNick(store, nick) {
  const { blobs } = await store.list({ prefix: "u_" });
  const all = await store.getMany(blobs.map((b) => b.key));
  return [...new Set(all
    .filter((a) => a && !a.deleted && String(a.name).toLowerCase() === nick && /@gmail\.com$/.test(a.email))
    .map((a) => a.email))].slice(0, 3);
}

// все живые аккаунты с этой почтой
async function findAccounts(store, email) {
  const idx = (await store.get("e_" + email)) || { ids: [] };
  const list = await Promise.all(idx.ids.map((id) => store.get("u_" + id)));
  return list.filter((a) => a && !a.deleted && a.email === email);
}

const DAY = 86400000;
// хто просить скидання: пристрій та IP (окремо для кожного акаунта)
const clientIp = (req) => String(req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
const whoKeys = (req, device) => [device && "d:" + String(device).slice(0, 64), clientIp(req) && "i:" + clientIp(req)].filter(Boolean).map(hash);
async function banOf(store, email, who) {
  const all = await Promise.all(who.map((w) => store.get("b_" + email + "_" + w)));
  return { until: Math.max(0, ...all.map((b) => b?.until || 0)), year: all.some((b) => b?.year && b.until > Date.now()) };
}

module.exports = wrapWeb(async (req) => {
  if (req.method !== "POST") return json(405, { error: "Method Not Allowed" });
  let body;
  try { body = JSON.parse((await req.text()) || "{}"); } catch (_) { return json(400, { error: "Bad JSON" }); }
  const store = getStore({ name: "accounts" });
  const resets = getStore({ name: "reset" });

  if (body.action === "request") {
    const login = String(body.login || body.email || "").trim().toLowerCase();
    const byNick = !login.includes("@");
    if (byNick ? !/^[a-z0-9_-]{3,20}$/.test(login) : !/^[^@\s]+@gmail\.com$/.test(login)) {
      return json(400, { error: "Enter your nickname or @gmail.com address." });
    }
    // адрес сайта берём только из настроек, а не из заголовков запроса
    const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const site = (process.env.SITE_URL || (domain ? "https://" + domain : "")).replace(/\/$/, "");
    if (!site || !process.env.BREVO_API_KEY) return json(500, { error: "SITE_URL or BREVO_API_KEY is not configured" });

    const emails = byNick ? await emailsByNick(store, login) : [login];
    const exists = byNick ? emails.length : (await findAccounts(store, login)).length;
    if (!exists) return json(404, { error: "Account not found." });

    // rid знає лише пристрій, що просив скидання; code він показує на екрані
    const rid = crypto.randomBytes(32).toString("base64url");
    const who = whoKeys(req, body.device);
    let blocked = false;
    const code = String(crypto.randomInt(1000, 10000));
    const exp = Date.now() + TTL;
    await resets.setJSON("r_" + hash(rid), { exp });

    const sent = [];
    let throttled = false;
    for (const email of emails) {
      const found = await findAccounts(store, email);
      if (!found.length) continue;
      if ((await banOf(resets, email, who)).until > Date.now()) { blocked = true; continue; }
      const last = await resets.get("c_" + email);
      if (last && Date.now() - last.at < 60000) { throttled = true; continue; }
      await resets.setJSON("c_" + email, { at: Date.now() });
      const token = crypto.randomBytes(32).toString("base64url");
      await resets.setJSON("t_" + hash(token), { email, exp, rid: hash(rid), who, code });
      const link = `${site}/auth/reset.html#${token}`;
      const r = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": process.env.BREVO_RESET_API_KEY || process.env.BREVO_API_KEY, "content-type": "application/json" },
        body: JSON.stringify({
          sender: { name: "Sprite World Support", email: "spriteworld3@gmail.com" },
          to: [{ email }],
          // письмо берётся только из шаблона Brevo
          templateId: Number(process.env.BREVO_RESET_TEMPLATE_ID) || 4,
          params: { LINK: link, NAME: found[0].name },
        }),
      });
      if (r.ok) sent.push(email);
      else console.error("Brevo error", r.status);
    }
    if (!sent.length) {
      if (blocked) return json(403, { error: "Password recovery for this account is blocked for you." });
      return throttled
        ? json(429, { error: "An email was just sent. Wait 1 minute and try again." })
        : json(502, { error: "Could not send the email. Try again later." });
    }
    // пошту показуємо тільки замаскованою
    return json(200, { ok: true, rid, code, sentTo: sent.map(mask).join(", ") });
  }

  // пристрій, що чекає, питає: чи вже натиснули Confirm
  if (body.action === "status") {
    const r = await resets.get("r_" + hash(String(body.rid || "")));
    if (!r || Date.now() > r.exp) return json(200, { status: "expired" });
    return json(200, { status: r.blocked ? "blocked" : r.done ? "done" : r.tokenKey ? "confirmed" : "waiting" });
  }

  // Confirm з листа (наприклад, з телефону)
  if (body.action === "approve") {
    const key = "t_" + hash(String(body.token || ""));
    const t = await resets.get(key);
    if (!t || Date.now() > t.exp) return json(400, { error: "The link is invalid or expired. Request a new one." });
    if (!t.rid || String(body.code || "") !== t.code) {
      return json(400, { error: "Wrong code. Enter the code shown on the device where you asked for the reset." });
    }
    const r = await resets.get("r_" + t.rid);
    if (!r || r.done) return json(400, { error: "This request is no longer active." });
    await resets.setJSON("r_" + t.rid, { exp: r.exp, tokenKey: key });
    return json(200, { ok: true });
  }

  // Block з листа: 1 день; 3 блокування за 30 днів — рік (відновлення і вхід у цей акаунт)
  if (body.action === "block") {
    const key = "t_" + hash(String(body.token || ""));
    const t = await resets.get(key);
    if (!t || Date.now() > t.exp) return json(400, { error: "The link is invalid or expired." });
    const mine = whoKeys(req, "")[0]; // IP власника не блокуємо
    for (const w of t.who || []) {
      if (w === mine) continue;
      const id = "b_" + t.email + "_" + w;
      const old = await resets.get(id);
      const hits = [...(old?.hits || []).filter((x) => Date.now() - x < 30 * DAY), Date.now()];
      const year = hits.length >= 3 || Boolean(old?.year && old.until > Date.now());
      await resets.setJSON(id, { hits, year, until: Date.now() + (year ? 365 : 1) * DAY });
    }
    await resets.delete(key);
    await resets.setJSON("r_" + t.rid, { exp: t.exp, done: true, blocked: true });
    return json(200, { ok: true });
  }

  // чи заблоковано вхід у цей акаунт з цього пристрою
  if (body.action === "check") {
    const login = String(body.login || "").trim().toLowerCase();
    const emails = login.includes("@") ? [login] : await emailsByNick(store, login);
    const who = whoKeys(req, body.device);
    for (const email of emails) if ((await banOf(resets, email, who)).year) return json(200, { banned: true });
    return json(200, { banned: false });
  }

  if (body.action === "reset") {
    const password = String(body.password || "");
    if (!PASS_RE.test(password)) return json(400, { error: "Password: 4-64 English characters." });
    // пароль міняє тільки пристрій, чий запит підтвердили з листа
    const r = await resets.get("r_" + hash(String(body.rid || "")));
    const key = r && r.tokenKey;
    const t = key && (await resets.get(key));
    if (!t || Date.now() > t.exp) return json(400, { error: "The request expired. Send a new link." });
    await resets.delete(key);
    if (t.rid) await resets.setJSON("r_" + t.rid, { exp: t.exp, done: true });
    for (const a of await findAccounts(store, t.email)) {
      a.password = sealPass(password);
      a.override = { ...a.override, password: a.password };
      await store.setJSON("u_" + a.id, a);
    }
    return json(200, { ok: true, email: t.email });
  }
  return json(400, { error: "Unknown action" });
});
