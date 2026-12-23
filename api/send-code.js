// Надсилає 6-значний код підтвердження на пошту через Brevo.
// Сам код у відповідь НЕ повертається — тільки підписаний токен,
// який перевіряє verify-code.js.
const crypto = require("crypto");
const { wrap } = require("./_lib");

const CODE_TTL_MS = 10 * 60 * 1000; // код живе 10 хвилин
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@gmail\.com$/i;

function json(statusCode, body) {
  return {
    statusCode,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

function b64url(str) {
  return Buffer.from(str, "utf8").toString("base64url");
}

function sign(secret, payloadB64) {
  return crypto.createHmac("sha256", secret).update(payloadB64).digest("base64url");
}

function codeHash(secret, email, code, nonce, exp) {
  return crypto
    .createHmac("sha256", secret)
    .update([email, code, nonce, exp].join("|"))
    .digest("hex");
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
    // Окремий секрет для підпису; якщо не заданий — береться з ключа Brevo
    const secret = process.env.SW_CODE_SECRET || "sw:" + apiKey;

    const { name, email } = JSON.parse(event.body || "{}");
    const cleanName = String(name || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();

    if (!cleanName || !cleanEmail) {
      return json(400, { error: "Name and email are required" });
    }
    if (!EMAIL_RE.test(cleanEmail)) {
      return json(400, { error: "Only @gmail.com addresses are supported" });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const nonce = crypto.randomBytes(8).toString("hex");
    const exp = Date.now() + CODE_TTL_MS;

    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        accept: "application/json",
        "api-key": apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sender: {
          name: "Sprite World Support",
          email: "spriteworld3@gmail.com",
        },
        to: [{ email: cleanEmail, name: cleanName }],
        templateId: 1,
        subject: "Your activation code: " + code,
        params: { NAME: cleanName, CODE: code },
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      return json(response.status, {
        error: data.message || "Failed to send email via Brevo",
      });
    }

    const payload = b64url(
      JSON.stringify({
        e: cleanEmail,
        x: exp,
        n: nonce,
        h: codeHash(secret, cleanEmail, code, nonce, exp),
      })
    );
    const token = payload + "." + sign(secret, payload);

    return json(200, { ok: true, token, expiresInSec: CODE_TTL_MS / 1000 });
  } catch (err) {
    return json(500, { error: err.message || "Internal Server Error" });
  }
};

module.exports = wrap(handler);
