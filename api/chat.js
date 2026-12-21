// Безкоштовний ШІ: Groq + OpenRouter(:free) + Cloudflare, ліміти на акаунт, картинки.
const crypto = require("node:crypto");
const { getStore, wrapWeb } = require("./_lib");

const DAY = 864e5;
const LIMITS = { msg: 120, app: 10, img: 10 };
const NAMES = { msg: "повідомлень", app: "ігор/сайтів/програм", img: "картинок" };
const env = process.env;
const orKey = () => env.OPENROUTER_API_KEY || env.OWNER_AI_KEY || env.AI_API_KEY || env.OPENROUTER_KEY || env.AI_KEY;
const cfOn = () => env.CF_ACCOUNT_ID && env.CF_API_TOKEN;
const cfUrl = (p) => `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/ai/${p}`;
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const limits = () => getStore({ name: "ailimits" });

// від сильнішої до слабшої
const RANK = [/gpt-oss-120b/, /deepseek/, /qwen.*(coder|max|235|397)/, /nemotron.*(ultra|super)/, /glm|kimi|minimax/, /llama.*70b/, /qwen/, /gemma.*(31|27)b/, /nemotron/, /gpt-oss-20b/, /llama/, /mistral/, /gemma/];
const rank = (id) => { const i = RANK.findIndex((r) => r.test(id.toLowerCase())); return i < 0 ? RANK.length : i; };
const label = (id) => id.split("/").pop().replace(":free", "").replace(/-instruct|-fp8|-fast$/g, "");

let cache = { at: 0, list: [] };
async function allModels() {
  if (Date.now() - cache.at < 6e5 && cache.list.length) return cache.list;
  const list = [];
  const add = (p, id, vision) => list.push({ id: p + "|" + id, p, model: id, vision: !!vision, rank: rank(id), label: label(id) });
  const get = (url, key) => fetch(url, { headers: { Authorization: "Bearer " + key }, signal: AbortSignal.timeout(8000) }).then((r) => r.json());
  await Promise.all([
    env.GROQ_API_KEY && get("https://api.groq.com/openai/v1/models", env.GROQ_API_KEY)
      .then((d) => d.data.filter((m) => !/whisper|tts|guard|orpheus|safeguard|compound/i.test(m.id)).forEach((m) => add("groq", m.id))).catch(() => {}),
    orKey() && get("https://openrouter.ai/api/v1/models", orKey())
      .then((d) => d.data.filter((m) => m.id.endsWith(":free") && !/guard|safety|embed|rerank/i.test(m.id))
        .forEach((m) => add("or", m.id, m.architecture?.input_modalities?.includes("image")))).catch(() => {}),
  ].filter(Boolean));
  if (cfOn()) {
    add("cf", "@cf/openai/gpt-oss-120b");
    add("cf", "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
    add("cf", "@cf/meta/llama-4-scout-17b-16e-instruct", true);
    add("cf", "@cf/openai/gpt-oss-20b");
  }
  list.sort((a, b) => a.rank - b.rank);
  cache = { at: Date.now(), list };
  return list;
}
async function cooldowns() {
  const c = (await limits().get("cooldown")) || {};
  for (const k in c) if (c[k] < Date.now()) delete c[k];
  return c;
}
async function listModels() {
  const [list, cd] = await Promise.all([allModels(), cooldowns()]);
  return list.map((m) => ({ id: m.id, label: m.label, until: cd[m.id] || 0, tag: m.vision ? "бачить фото" : /coder|deepseek|120b|ultra|glm|kimi/i.test(m.model) ? "розумна, код" : m.rank >= 9 ? "швидка, слабша" : "звичайна", group: m.vision ? "👁 Бачать фото" : /coder|deepseek|120b|ultra|glm|kimi/i.test(m.model) ? "🧠 Розумні та код" : m.rank >= 9 ? "⚡ Швидкі та слабші" : "💬 Звичайні" }));
}

// прості запитання (привіт, шкільні) -> легші моделі, щоб берегти ліміти сильних
const LIGHT = [/gpt-oss-20b/, /gemma.*(26|31)b/, /llama.*(8b|scout)/, /lightning/];
const HARD = /```|код|code|скрипт|script|програм|плагін|плагин|конфіг|конфиг|сайт|html|python|java|зроби|сделай|створи|создай|напиши|виправ|исправ|переробь|доведи|докажи|детально|подробно|реферат|твір|сочинен|есе|эссе/i;
function isSimple(messages, text) {
  if (!text || text.length > 200 || HARD.test(text)) return false;
  return !messages.slice(-4).some((m) => m.role !== "system" && String(m.content).includes("```"));
}

async function chat(wanted, messages, kind, text) {
  const list = await allModels();
  const cd = await cooldowns();
  const vision = messages.some((m) => Array.isArray(m.content) && m.content.some((c) => c.type === "image_url"));
  const chosen = list.find((m) => m.id === wanted); // тільки зі списку безкоштовних
  let pool = list.filter((m) => !cd[m.id] && (!vision || m.vision));
  if (!chosen && !vision && kind !== "app" && isSimple(messages, text)) {
    const order = (m) => { const i = LIGHT.findIndex((r) => r.test(m.model.toLowerCase())); return i < 0 ? 100 : i * 10 + { groq: 0, or: 1, cf: 2 }[m.p]; };
    pool.sort((a, b) => order(a) - order(b));
  }
  if (chosen && pool.includes(chosen)) pool = [chosen, ...pool.filter((m) => m !== chosen)];
  const start = Date.now();
  let changed = false, out = null;
  for (const m of pool.slice(0, 6)) {
    const left = 52000 - (Date.now() - start);
    if (left < 5000) break;
    const url = m.p === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : m.p === "or" ? "https://openrouter.ai/api/v1/chat/completions" : cfUrl("v1/chat/completions");
    const key = m.p === "groq" ? env.GROQ_API_KEY : m.p === "or" ? orKey() : env.CF_API_TOKEN;
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: "Bearer " + key },
        body: JSON.stringify({ model: m.model, messages, max_tokens: kind === "app" ? 7000 : 2048 }),
        signal: AbortSignal.timeout(Math.min(left, kind === "app" ? 45000 : 22000)),
      });
      const d = await r.json().catch(() => ({}));
      const text = d.choices?.[0]?.message?.content;
      if (r.ok && text) { out = { text: String(text).trim(), model: m.label }; break; }
      if (r.status === 429 || r.status === 402) {
        const sec = Number(r.headers.get("retry-after")) || 600;
        cd[m.id] = Date.now() + sec * 1000; changed = true;
      }
    } catch (_) {}
  }
  if (changed) await limits().setJSON("cooldown", cd);
  return out;
}

async function image(prompt, source) {
  let init;
  const headers = { Authorization: "Bearer " + env.CF_API_TOKEN };
  if (source) {
    const body = new FormData();
    body.append("prompt", prompt);
    body.append("input_image_0", new Blob([Buffer.from(source.split(",")[1], "base64")], { type: "image/jpeg" }), "in.jpg");
    init = { method: "POST", headers, body };
  } else init = { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ prompt: prompt.slice(0, 2000), steps: 4 }) };
  const model = source ? "@cf/black-forest-labs/flux-2-klein-4b" : "@cf/black-forest-labs/flux-1-schnell";
  const r = await fetch(cfUrl("run/" + model), { ...init, signal: AbortSignal.timeout(40000) });
  const d = await r.json().catch(() => ({}));
  if (!d.result?.image) throw new Error(r.status === 429 ? "Спільний денний ліміт картинок сайту закінчився, спробуй пізніше." : "Не вдалося створити картинку (" + r.status + ").");
  return "data:image/jpeg;base64," + d.result.image;
}

// img:cat у коді гри -> справжня картинка з відкритої бібліотеки (CC0 / public domain)
async function fillImages(text) {
  const tags = [...new Set(text.match(/\bimg:[a-z0-9_-]+/g) || [])].slice(0, 8).sort((a, b) => b.length - a.length);
  for (const t of tags) {
    try {
      const q = encodeURIComponent(t.slice(4).replace(/[-_]/g, " "));
      const d = await (await fetch(`https://api.openverse.org/v1/images/?q=${q}&license=cc0,pdm&page_size=1`, { signal: AbortSignal.timeout(4000) })).json();
      if (d.results?.[0]?.url) text = text.split(t).join(d.results[0].url);
    } catch (_) {}
  }
  return text;
}

async function usage(email) {
  const u = (await limits().get("u_" + email)) || {};
  const now = Date.now();
  for (const k in LIMITS) {
    const b = u[k];
    if (!b || now >= (b.until || b.start + DAY)) u[k] = { n: 0, start: now, until: 0 };
  }
  return u;
}
const view = (u) => Object.fromEntries(Object.keys(LIMITS).map((k) => [k, { n: u[k].n, max: LIMITS[k], resetAt: u[k].n ? u[k].until || u[k].start + DAY : 0 }]));

async function auth(req) {
  const email = String(req.headers.get("x-sw-email") || "").trim().toLowerCase();
  const pass = Buffer.from(req.headers.get("x-sw-pass") || "");
  if (!email || email.length > 120) return null;
  const accounts = getStore({ name: "accounts" });
  const idx = await accounts.get("e_" + email);
  for (const id of (idx?.ids || []).slice(0, 20)) {
    const a = await accounts.get("u_" + id);
    const p = Buffer.from(String(a?.password || ""));
    if (a && !a.deleted && p.length === pass.length && crypto.timingSafeEqual(p, pass)) return email;
  }
  return null;
}

const DRAW = /(намалюй|нарисуй|^draw )|(створи|згенеруй|зроби|сгенерируй|создай|сделай|generate|create|make)[^.\n]{0,30}(фото|зображен|картин|малюн|аватар|изображен|рисунок|image|picture)/i;
const EDIT = /^\s*(зміни|додай|прибери|заміни|перефарбуй|відредагуй|зроби|измени|добавь|убери|замени|сделай|edit|add|remove|change|make)/i;

const handler = async (req) => {
  if (req.method !== "POST") return json(405, { error: { message: "Method not allowed" } });
  try {
    const email = await auth(req);
    if (!email) return json(401, { error: { message: "Увійди в акаунт знову (або зачекай кілька секунд на синхронізацію)." } });
    const body = JSON.parse((await req.text()) || "{}");
    const u = await usage(email);
    if (body.action === "usage") return json(200, { usage: view(u) });

    const messages = (body.messages || []).slice(-30);
    while (messages.length > 3 && JSON.stringify(messages.slice(1, -1)).length > 60000) messages.splice(1, 1);
    const text = String(body.text || "");
    const source = body.image;
    const isImg = body.kind !== "app" && (source ? EDIT.test(text) : DRAW.test(text));
    const bucket = isImg ? "img" : body.kind === "app" ? "app" : "msg";
    const b = u[bucket];
    if (b.n >= LIMITS[bucket]) return json(429, { error: { code: "limit", message: `Твій ліміт ${NAMES[bucket]} закінчився.`, resetAt: b.until }, usage: view(u) });

    let reply, model, img;
    if (isImg) {
      if (!cfOn()) throw new Error("Картинки ще не налаштовані (CF_ACCOUNT_ID, CF_API_TOKEN).");
      const t = await chat("", [{ role: "system", content: "Translate the image request into a short English prompt. Reply with the prompt only." }, { role: "user", content: text }], "chat");
      img = await image(t?.text || text, source);
      reply = "Готово 🖼"; model = source ? "FLUX.2 Klein" : "FLUX schnell";
    } else {
      if (body.kind === "app" && messages[0]) messages[0].content += "\nFor a game, site or mini app return one complete self-contained ```html block that runs as is, with good graphics (CSS, canvas, SVG). For photos use placeholders like img:cat or img:space-background as the URL (English words); they are replaced with real pictures.";
      const out = await chat(body.model, messages, body.kind, text);
      if (!out) return json(503, { error: { message: "Усі безкоштовні моделі зараз зайняті або на ліміті. Спробуй трохи пізніше." } });
      reply = body.kind === "app" ? await fillImages(out.text) : out.text;
      model = out.model;
    }
    if (!b.n) { b.start = Date.now(); b.until = b.start + DAY; } // 24 год рівно від першого використання
    b.n++;
    await limits().setJSON("u_" + email, u);
    return json(200, { reply, model, image: img, usage: view(u) });
  } catch (e) {
    return json(500, { error: { message: e.message } });
  }
};

module.exports = wrapWeb(handler);
module.exports.listModels = listModels;
