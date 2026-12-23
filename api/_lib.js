// Спільні утиліти для функцій Vercel (папка api/). Файли з "_" не стають маршрутами.
// Сховище: Upstash Redis через REST (інтеграція з Vercel Marketplace).
// Змінні середовища: UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
// (або KV_REST_API_URL + KV_REST_API_TOKEN — Vercel додає їх сам після підключення).

async function readBody(req) {
  try {
    if (req.body !== undefined && req.body !== null) {
      if (typeof req.body === "string") return req.body;
      if (Buffer.isBuffer(req.body)) return req.body.toString("utf8");
      return JSON.stringify(req.body);
    }
  } catch (_) {
    return "{bad";
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

// Адаптер для функцій у стилі { httpMethod, body } -> { statusCode, headers, body }
function wrap(handler) {
  return async (req, res) => {
    let out;
    try {
      out = await handler({ httpMethod: req.method, body: await readBody(req), headers: req.headers });
    } catch (e) {
      out = { statusCode: 500, headers: { "content-type": "application/json" }, body: JSON.stringify({ error: e.message || "Internal Server Error" }) };
    }
    res.statusCode = out.statusCode;
    Object.entries(out.headers || {}).forEach(([k, v]) => res.setHeader(k, v));
    res.end(out.body);
  };
}

// Адаптер для функцій у стилі Web (Request -> Response)
function wrapWeb(fn) {
  return async (req, res) => {
    const text = await readBody(req);
    const webReq = {
      method: req.method,
      headers: {
        get: (n) => {
          const v = req.headers[String(n).toLowerCase()];
          return Array.isArray(v) ? v[0] : v === undefined ? null : v;
        },
      },
      text: async () => text,
    };
    let out;
    try {
      out = await fn(webReq);
    } catch (e) {
      out = new Response(JSON.stringify({ error: e.message || "Internal Server Error" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      });
    }
    res.statusCode = out.status;
    out.headers.forEach((v, k) => res.setHeader(k, v));
    res.end(await out.text());
  };
}

function redisConf() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) {
    throw new Error("Redis не підключено. У Vercel: проєкт → Storage → Create → Upstash Redis → Connect Project, потім Deployments → Redeploy (змінні UPSTASH_REDIS_REST_URL / KV_REST_API_URL з’являються лише після нового деплою).");
  }
  return { url, token };
}

async function cmd(args) {
  const { url, token } = redisConf();
  const r = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify(args),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.error) throw new Error(data.error || "Redis error " + r.status);
  return data.result;
}

function parse(v) {
  if (v === null || v === undefined) return null;
  try {
    return JSON.parse(v);
  } catch (_) {
    return null;
  }
}

// Те саме API, що було в Upstash Redis: get / setJSON / delete / list
function getStore({ name }) {
  const p = name + ":";
  return {
    async get(key) {
      return parse(await cmd(["GET", p + key]));
    },
    async setJSON(key, value) {
      await cmd(["SET", p + key, JSON.stringify(value)]);
    },
    async delete(key) {
      await cmd(["DEL", p + key]);
    },
    async list(opts) {
      const prefix = (opts && opts.prefix) || "";
      let cursor = "0";
      const keys = [];
      do {
        const res = await cmd(["SCAN", cursor, "MATCH", p + prefix + "*", "COUNT", "500"]);
        cursor = String(res[0]);
        res[1].forEach((k) => keys.push(k.slice(p.length)));
      } while (cursor !== "0");
      return { blobs: [...new Set(keys)].map((key) => ({ key })) };
    },
    async getMany(keys) {
      const out = [];
      for (let i = 0; i < keys.length; i += 300) {
        const part = keys.slice(i, i + 300);
        const vals = await cmd(["MGET", ...part.map((k) => p + k)]);
        vals.forEach((v) => out.push(parse(v)));
      }
      return out;
    },
  };
}

// Паролі в базі зберігаються зашифрованими (AES-256-GCM). Ключ — змінна SW_PASS_KEY у Vercel.
// Не змінюйте й не губіть ключ: без нього збережені паролі не прочитати.
const crypto = require("node:crypto");
const passKey = () => process.env.SW_PASS_KEY && crypto.createHash("sha256").update(process.env.SW_PASS_KEY).digest();

function sealPass(plain) {
  const key = passKey();
  if (!key) return String(plain);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
  return "enc1:" + Buffer.concat([iv, c.getAuthTag(), data]).toString("base64");
}

function openPass(stored) {
  const s = String(stored || "");
  // старі записи без шифрування
  if (!s.startsWith("enc1:")) return s;
  const key = passKey();
  const b = Buffer.from(s.slice(5), "base64");
  if (b.length < 32) return s; // це не шифр, а старий пароль, схожий на нього
  if (!key) throw new Error("SW_PASS_KEY is not configured");
  const d = crypto.createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}

module.exports = { readBody, wrap, wrapWeb, getStore, sealPass, openPass };
