// Сброс пароля по ссылке из письма. Ссылка одноразовая и живёт 30 минут.
const crypto = require("node:crypto");
const { getStore, wrapWeb } = require("./_lib");

const TTL = 30 * 60 * 1000;
const PASS_RE = /^[A-Za-z0-9!@#$%^&*()_+\-=\[\]{};':"|,.<>/?~`]{4,64}$/;
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const hash = (t) => crypto.createHash("sha256").update(t).digest("hex");

// все живые аккаунты с этой почтой
async function findAccounts(store, email) {
  const idx = (await store.get("e_" + email)) || { ids: [] };
  const list = await Promise.all(idx.ids.map((id) => store.get("u_" + id)));
  return list.filter((a) => a && !a.deleted && a.email === email);
}

module.exports = wrapWeb(async (req) => {
  if (req.method !== "POST") return json(405, { error: "Method Not Allowed" });
  let body;
  try { body = JSON.parse((await req.text()) || "{}"); } catch (_) { return json(400, { error: "Bad JSON" }); }
  const store = getStore({ name: "accounts" });
  const resets = getStore({ name: "reset" });

  if (body.action === "request") {
    const email = String(body.email || "").trim().toLowerCase();
    if (!/^[^@\s]+@gmail\.com$/.test(email)) return json(400, { error: "Enter a valid @gmail.com address." });
    // адрес сайта берём только из настроек, а не из заголовков запроса
    const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const site = (process.env.SITE_URL || (domain ? "https://" + domain : "")).replace(/\/$/, "");
    if (!site || !process.env.BREVO_API_KEY) return json(500, { error: "SITE_URL or BREVO_API_KEY is not configured" });

    const last = await resets.get("c_" + email);
    const found = await findAccounts(store, email);
    if (found.length && !(last && Date.now() - last.at < 60000)) {
      await resets.setJSON("c_" + email, { at: Date.now() });
      const token = crypto.randomBytes(32).toString("base64url");
      await resets.setJSON("t_" + hash(token), { email, exp: Date.now() + TTL });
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
      if (!r.ok) console.error("Brevo error", r.status);
    }
    // одинаковый ответ, чтобы нельзя было проверить, чья почта зарегистрирована
    return json(200, { ok: true });
  }

  if (body.action === "reset") {
    const password = String(body.password || "");
    if (!PASS_RE.test(password)) return json(400, { error: "Password: 4-64 English characters." });
    const key = "t_" + hash(String(body.token || ""));
    const t = await resets.get(key);
    if (!t || Date.now() > t.exp) return json(400, { error: "The link is invalid or expired. Request a new one." });
    await resets.delete(key);
    for (const a of await findAccounts(store, t.email)) {
      a.password = password;
      a.override = { ...a.override, password };
      await store.setJSON("u_" + a.id, a);
    }
    return json(200, { ok: true, email: t.email });
  }
  return json(400, { error: "Unknown action" });
});
