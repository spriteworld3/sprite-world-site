const { wrapWeb } = require("./_lib");
const { listModels } = require("./chat.js");
module.exports = wrapWeb(async () => new Response(JSON.stringify({ models: await listModels() }), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }));
