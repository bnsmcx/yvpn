// Tests for the Functions relay (apps/web/functions/lib/relay.js).
//   node --test apps/web/functions/test/
// No network and no dependencies: relay() takes the fetch it should use.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { relay, ALLOWED } = require("../lib/relay.js");

const AUTH = { authorization: "Bearer tskey-api-test" };

// A fake fetch that records what it was asked and answers with `res`.
function fakeFetch(res = new Response('{"ok":true}', { status: 200, headers: { "Content-Type": "application/json" } })) {
  const calls = [];
  const f = async (url, opts) => { calls.push({ url, opts }); if (res instanceof Error) throw res; return res; };
  f.calls = calls;
  return f;
}

const call = (name, http, f) => relay(name, { http: { headers: AUTH, ...http } }, f);

test("forwards each allowlisted endpoint to the same path on api.tailscale.com", async () => {
  const cases = [
    ["tailnet", "GET", "/-/keys"],
    ["tailnet", "POST", "/-/keys"],
    ["tailnet", "GET", "/-/keys/k123"],
    ["tailnet", "DELETE", "/-/keys/k123"],
    ["tailnet", "GET", "/-/devices"],
    ["device", "GET", "/n123/routes"],
    ["device", "POST", "/n123/routes"],
  ];
  for (const [name, method, p] of cases) {
    const f = fakeFetch();
    const r = await call(name, { method, path: p }, f);
    assert.equal(r.statusCode, 200, `${method} ${name}${p}`);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].url, `https://api.tailscale.com/api/v2/${name}${p}`);
    assert.equal(f.calls[0].opts.method, method);
  }
});

test("keeps the query string", async () => {
  const f = fakeFetch();
  await call("tailnet", { method: "GET", path: "/-/devices", queryString: "fields=all" }, f);
  assert.equal(f.calls[0].url, "https://api.tailscale.com/api/v2/tailnet/-/devices?fields=all");
});

test("forwards only the token, content type, accept and body", async () => {
  const f = fakeFetch();
  await call("tailnet", {
    method: "POST", path: "/-/keys", body: '{"capabilities":{}}',
    headers: { ...AUTH, "content-type": "application/json", cookie: "a=b", origin: "https://x.example", "x-forwarded-for": "1.2.3.4" },
  }, f);
  assert.deepEqual(f.calls[0].opts.headers, {
    "Authorization": "Bearer tskey-api-test",
    "Content-Type": "application/json",
    "Accept": "application/json",
  });
  assert.equal(f.calls[0].opts.body, '{"capabilities":{}}');
});

test("decodes a base64 body", async () => {
  const f = fakeFetch();
  await call("device", { method: "POST", path: "/n1/routes", body: Buffer.from('{"routes":[]}').toString("base64"), isBase64Encoded: true }, f);
  assert.equal(f.calls[0].opts.body, '{"routes":[]}');
});

test("sends no body on GET", async () => {
  const f = fakeFetch();
  await call("tailnet", { method: "GET", path: "/-/devices", body: "ignored" }, f);
  assert.equal(f.calls[0].opts.body, undefined);
});

test("refuses paths and methods off the allowlist with 403", async () => {
  for (const [name, method, p] of [
    ["tailnet", "GET", "/-/acl"],
    ["tailnet", "DELETE", "/-/devices"],
    ["device", "DELETE", "/n1"],
    ["tailnet", "GET", "/-/keys/../acl"],
    ["tailnet", "GET", "/-/keys/..\\acl"],
    ["tailnet", "DELETE", "/-/keys/..\\..\\..\\device\\12345"],
    ["tailnet", "GET", "/-/keys/%2e%2e"],
    ["tailnet", "GET", "/-/keys/%2E%2E/..%2facl"],
    ["device", "GET", "/n1/routes/../../../tailnet/-/acl"],
    ["tailnet", "DELETE", "/-/keys/..%2F..%2F..%2Fdevice%2F1"],
    ["device", "GET", "/..%2f..%2ftailnet%2f-%2facl/routes"],
    ["tailnet", "GET", "/-/keys/a%5Cb"],
    ["tailnet", "GET", ""],
  ]) {
    const f = fakeFetch();
    const r = await call(name, { method, path: p }, f);
    assert.equal(r.statusCode, 403, `${method} ${name}${p}`);
    assert.match(JSON.parse(r.body).message, /^yvpn-proxy: .* is not on the allowlist$/);
    assert.equal(f.calls.length, 0);
  }
});

test("refuses a call with no Authorization header with 401", async () => {
  const f = fakeFetch();
  const r = await relay("tailnet", { http: { method: "GET", path: "/-/devices", headers: {} } }, f);
  assert.equal(r.statusCode, 401);
  assert.equal(JSON.parse(r.body).message, "yvpn-proxy: missing Authorization header");
  assert.equal(f.calls.length, 0);
});

test("checks the path Tailscale will actually be sent", async () => {
  // Whatever goes upstream must itself be on the allowlist, after URL parsing.
  const f = fakeFetch();
  await call("tailnet", { method: "GET", path: "/-/keys/k%201" }, f);
  assert.equal(f.calls.length, 1);
  assert.equal(new URL(f.calls[0].url).pathname, "/api/v2/tailnet/-/keys/k%201");
});

test("answers 502 when the body can't be read", async () => {
  const res = new Response("x", { status: 200 });
  res.text = async () => { throw new Error("socket hang up"); };
  const r = await call("tailnet", { method: "GET", path: "/-/devices" }, fakeFetch(res));
  assert.equal(r.statusCode, 502);
  assert.equal(JSON.parse(r.body).message, "yvpn-proxy: upstream unreachable: socket hang up");
});

test("gives up on Tailscale before the function's own time limit", async () => {
  const f = fakeFetch();
  await call("tailnet", { method: "GET", path: "/-/devices" }, f);
  assert.ok(f.calls[0].opts.signal instanceof AbortSignal);
});

test("answers 502 when Tailscale can't be reached", async () => {
  const r = await call("tailnet", { method: "GET", path: "/-/devices" }, fakeFetch(new Error("ECONNRESET")));
  assert.equal(r.statusCode, 502);
  assert.equal(JSON.parse(r.body).message, "yvpn-proxy: upstream unreachable: ECONNRESET");
});

test("passes Tailscale's status, content type and body back", async () => {
  const r = await call("tailnet", { method: "GET", path: "/-/devices" },
    fakeFetch(new Response('{"message":"API token invalid"}', { status: 401, headers: { "Content-Type": "application/json; charset=utf-8" } })));
  assert.equal(r.statusCode, 401);
  assert.equal(r.headers["Content-Type"], "application/json; charset=utf-8");
  assert.equal(r.body, '{"message":"API token invalid"}');
});

test("an empty upstream body stays empty", async () => {
  const r = await call("tailnet", { method: "DELETE", path: "/-/keys/k1" }, fakeFetch(new Response(null, { status: 200 })));
  assert.equal(r.statusCode, 200);
  assert.equal(r.body, undefined);
});

test("sets no CORS headers", async () => {
  const r = await call("tailnet", { method: "GET", path: "/-/devices" }, fakeFetch());
  assert.deepEqual(Object.keys(r.headers).filter((h) => /^access-control/i.test(h)), []);
});

test("allows exactly what proxy/worker.js allows", () => {
  const worker = fs.readFileSync(path.join(HERE, "..", "..", "proxy", "worker.js"), "utf8");
  const block = worker.slice(worker.indexOf("const ALLOWED"), worker.indexOf("];", worker.indexOf("const ALLOWED")));
  const fromWorker = [...block.matchAll(/re:\s*\/(.+?)\/,\s*methods:\s*\[([^\]]*)\]/g)]
    .map(([, re, m]) => ({ re, methods: m.split(",").map((s) => s.trim().replace(/"/g, "")) }));
  assert.equal(fromWorker.length, 4);
  assert.deepEqual(ALLOWED.map((a) => ({ re: a.re.source, methods: a.methods })), fromWorker);
});

test("each function is a thin wrapper that includes the shared relay", () => {
  for (const name of ["tailnet", "device"]) {
    const dir = path.join(HERE, "..", "packages", "v2", name);
    const inc = fs.readFileSync(path.join(dir, ".include"), "utf8").split("\n").map((s) => s.trim()).filter(Boolean);
    assert.ok(inc.includes("../../../lib/relay.js"), `${name}/.include`);
    assert.match(fs.readFileSync(path.join(dir, "index.js"), "utf8"), new RegExp(`relay\\("${name}", args\\)`));
  }
});
