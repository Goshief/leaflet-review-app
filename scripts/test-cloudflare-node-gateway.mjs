import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const gateway = await import("../cloudflare/node-gateway.mjs");
const originalFetch = globalThis.fetch;
const calls = [];
globalThis.fetch = async (request) => {
  calls.push(request);
  return new Response("backend-ok", { status: 201, headers: { "set-cookie": "session=test; HttpOnly" } });
};
try {
  const request = new Request("https://edge.example/api/cron/lidl-pages?dry=1", {
    method: "POST",
    headers: {
      authorization: "Bearer token",
      cookie: "session=test",
      "x-forwarded-host": "attacker.example",
      "x-forwarded-for": "1.2.3.4",
    },
    body: "payload",
  });
  const result = await gateway.default.fetch(request);
  assert.equal(result.status, 201);
  assert.equal(result.headers.get("set-cookie"), "session=test; HttpOnly");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://leaflet-review-app.vercel.app/api/cron/lidl-pages?dry=1");
  assert.equal(calls[0].headers.get("authorization"), "Bearer token");
  assert.equal(calls[0].headers.get("cookie"), "session=test");
  assert.equal(calls[0].headers.get("x-forwarded-host"), null);
  assert.equal(calls[0].headers.get("x-forwarded-for"), null);
  assert.equal(calls[0].redirect, "manual");
  assert.equal(await calls[0].text(), "payload");
  const config = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  assert.ok(config.includes("cloudflare/node-gateway.mjs"));
  assert.ok(!config.includes(".open-next/worker.js"));
  assert.equal(existsSync(new URL("../open-next.config.ts", import.meta.url)), false, "OpenNext config must not hijack Wrangler deploy");
  console.log("Cloudflare Node gateway contract checks passed");
} finally {
  globalThis.fetch = originalFetch;
}
