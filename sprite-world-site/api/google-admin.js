// Видає адмін-токен після входу через Google (щоб адмін бачив усіх гравців і так само,
// як при вході по коду з пошти). Токен Google перевіряється на сервері.
const crypto = require("crypto");
const { wrap } = require("./_lib");

const GOOGLE_CLIENT_ID =
  "1031793869821-b2rga8mkqosu0ehsuej50mhcp7b2u4i6.apps.googleusercontent.com";
const ADMIN_EMAILS = [
  "kocuramikola2013@gmail.com",
  "spriteworld3@gmail.com",
  "informat7kocura@gmail.com",
];

function json(statusCode, body) {
  return {
    statusCode,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

const handler = async function (event) {
  if (event.httpMethod !== "POST") return json(405, { error: "Method Not Allowed" });

  try {
    const apiKey = process.env.BREVO_API_KEY;
    if (!apiKey) return json(500, { error: "BREVO_API_KEY is not configured" });
    const secret = process.env.SW_CODE_SECRET || "sw:" + apiKey;

    const { accessToken } = JSON.parse(event.body || "{}");
    if (!accessToken || typeof accessToken !== "string" || accessToken.length > 4096) {
      return json(400, { error: "Invalid request" });
    }

    // Токен має бути виданий саме для цього сайту
    const infoRes = await fetch(
      "https://oauth2.googleapis.com/tokeninfo?access_token=" + encodeURIComponent(accessToken)
    );
    const info = await infoRes.json().catch(() => ({}));
    if (!infoRes.ok || !info.email) return json(401, { error: "Invalid Google token" });
    if (info.aud !== GOOGLE_CLIENT_ID && info.azp !== GOOGLE_CLIENT_ID) {
      return json(401, { error: "Token was issued for another app" });
    }
    if (String(info.email_verified) !== "true") {
      return json(401, { error: "Email is not verified" });
    }

    const email = String(info.email).trim().toLowerCase();
    if (!ADMIN_EMAILS.includes(email)) return json(200, { ok: true, admin: false });

    const adm = Buffer.from(
      JSON.stringify({ e: email, r: "admin", x: Date.now() + 12 * 60 * 60 * 1000 }),
      "utf8"
    ).toString("base64url");
    const sig = crypto.createHmac("sha256", secret).update("adm:" + adm).digest("base64url");
    return json(200, { ok: true, admin: true, adminToken: adm + "." + sig });
  } catch (err) {
    return json(500, { error: err.message || "Internal Server Error" });
  }
};

module.exports = wrap(handler);
