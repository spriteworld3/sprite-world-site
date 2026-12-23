// Вход через GitHub (OAuth). Секрет хранится только на сервере.
const crypto = require("node:crypto");

const sign = (v) => crypto.createHmac("sha256", process.env.GITHUB_CLIENT_SECRET).update(v).digest("base64url");
const cookie = (name, value, age) => `${name}=${value}; Path=/api/github-auth; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const readCookie = (req, name) => (String(req.headers.cookie || "").match(new RegExp("(?:^|; )" + name + "=([^;]*)")) || [])[1] || "";

function send(res, status, headers, body = "") {
  res.statusCode = status;
  Object.entries({ "cache-control": "no-store", ...headers }).forEach(([k, v]) => res.setHeader(k, v));
  res.end(body);
}

module.exports = async (req, res) => {
  const { GITHUB_CLIENT_ID: id, GITHUB_CLIENT_SECRET: secret } = process.env;
  const site = String(process.env.SITE_URL || "").replace(/\/$/, "");
  const back = (q) => send(res, 302, { location: `${site}/auth/auth.html?${q}` });
  if (!id || !secret || !site) return send(res, 500, {}, "Set GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET and SITE_URL, then redeploy.");
  const url = new URL(req.url, site);

  // страница входа забирает результат (один раз)
  if (url.searchParams.has("me")) {
    const [data, sig = ""] = readCookie(req, "gh_user").split(".");
    let user = null;
    if (data && sig.length === sign(data).length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(sign(data)))) {
      const u = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
      if (Date.now() < u.exp) user = { email: u.email, name: u.name };
    }
    return send(res, user ? 200 : 401, { "content-type": "application/json", "set-cookie": cookie("gh_user", "", 0) }, JSON.stringify(user || {}));
  }

  const code = url.searchParams.get("code");
  if (!code) {
    if (url.searchParams.has("error")) return back("gh_error=cancelled");
    const state = crypto.randomBytes(16).toString("hex");
    const q = new URLSearchParams({ client_id: id, redirect_uri: site + "/api/github-auth", scope: "user:email", state });
    return send(res, 302, { location: "https://github.com/login/oauth/authorize?" + q, "set-cookie": cookie("gh_state", state, 600) });
  }

  try {
    if (!url.searchParams.get("state") || url.searchParams.get("state") !== readCookie(req, "gh_state")) return back("gh_error=state");
    const token = (await (await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ client_id: id, client_secret: secret, code, redirect_uri: site + "/api/github-auth" }),
    })).json()).access_token;
    if (!token) return back("gh_error=token");
    const get = async (path) => (await fetch("https://api.github.com/" + path, {
      headers: { authorization: "Bearer " + token, accept: "application/vnd.github+json", "user-agent": "sprite-world" },
    })).json();
    const [user, emails] = await Promise.all([get("user"), get("user/emails")]);
    // берём только подтверждённый Gmail (сайт работает с Gmail)
    const gmails = (Array.isArray(emails) ? emails : []).filter((e) => e.verified && /@gmail\.com$/i.test(e.email));
    const email = (gmails.find((e) => e.primary) || gmails[0])?.email.toLowerCase();
    if (!email) return back("gh_error=email");
    const data = Buffer.from(JSON.stringify({ email, name: user.login, exp: Date.now() + 120000 })).toString("base64url");
    return send(res, 302, { location: site + "/auth/auth.html?github=1", "set-cookie": cookie("gh_user", data + "." + sign(data), 120) });
  } catch (e) {
    console.error(e);
    return back("gh_error=server");
  }
};
