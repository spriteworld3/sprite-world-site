// Перевіряє код, введений користувачем, проти токена з send-code.js.
const crypto = require("crypto");
const { wrap } = require("./_lib");

function json(statusCode, body) {
  return {
    statusCode,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

const handler = async function (event) {
  if (event.httpMethod !== "POST") {
    return json(405, { error: "Method Not Allowed" });
  }

  try {
    const apiKey = process.env.BREVO_API_KEY;
    if (!apiKey) {
      return json(500, { error: "BREVO_API_KEY is not configured" });
    }
    const secret = process.env.SW_CODE_SECRET || "sw:" + apiKey;

    const { email, code, token } = JSON.parse(event.body || "{}");
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanCode = String(code || "").trim();
    const parts = String(token || "").split(".");

    if (!cleanEmail || !/^\d{6}$/.test(cleanCode) || parts.length !== 2) {
      return json(400, { error: "Invalid request" });
    }

    const [payloadB64, sig] = parts;
    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(payloadB64)
      .digest("base64url");
    if (!safeEqual(sig, expectedSig)) {
      return json(400, { error: "Invalid code" });
    }

    let p;
    try {
      p = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    } catch (_) {
      return json(400, { error: "Invalid code" });
    }

    if (Date.now() > Number(p.x)) {
      return json(400, { error: "Code expired. Request a new one." });
    }
    if (p.e !== cleanEmail) {
      return json(400, { error: "Invalid code" });
    }

    const expectedHash = crypto
      .createHmac("sha256", secret)
      .update([cleanEmail, cleanCode, p.n, p.x].join("|"))
      .digest("hex");

    if (!safeEqual(p.h, expectedHash)) {
      return json(400, { error: "Wrong code" });
    }

    // Адмін-пошта: видаємо підписаний токен (12 годин) для admin-панелі
    const ADMIN_EMAILS = [
      "kocuramikola2013@gmail.com",
      "spriteworld3@gmail.com",
      "informat7kocura@gmail.com",
    ];
    const result = { ok: true };
    if (ADMIN_EMAILS.includes(cleanEmail)) {
      const adm = Buffer.from(
        JSON.stringify({ e: cleanEmail, r: "admin", x: Date.now() + 12 * 60 * 60 * 1000 }),
        "utf8"
      ).toString("base64url");
      const admSig = crypto.createHmac("sha256", secret).update("adm:" + adm).digest("base64url");
      result.adminToken = adm + "." + admSig;
    }
    return json(200, result);
  } catch (err) {
    return json(500, { error: err.message || "Internal Server Error" });
  }
};

module.exports = wrap(handler);
