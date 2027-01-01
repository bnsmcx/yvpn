/**
 * yVPN web: the Tailscale relay as a DigitalOcean Function.
 *
 * App Platform serves index.html as a static site and routes /api/ on the same
 * origin to this function, so the page needs no proxy URL and the browser never
 * makes a cross-origin request. It is the third copy of the relay, beside
 * proxy/worker.js (Cloudflare) and proxy/main.go (local), and forwards exactly
 * the same four endpoints; test/relay.test.mjs holds the copies to one list.
 *
 * The relay holds no secrets. The browser sends its own Tailscale key in the
 * Authorization header, which is passed straight through. The DigitalOcean
 * token never reaches it. `web-custom-options` in project.yml turns off the
 * CORS headers Functions would otherwise add, so other sites can't drive it
 * from a browser.
 *
 * App Platform invokes /api/v2/<name>/<rest> as function <name> in package v2,
 * with <rest> in http.path, so each function rebuilds the full Tailscale path
 * from its own name.
 */

const UPSTREAM = "https://api.tailscale.com";

const ALLOWED = [
  { re: /^\/api\/v2\/tailnet\/[^/]+\/keys$/,          methods: ["GET", "POST"] },
  { re: /^\/api\/v2\/tailnet\/[^/]+\/keys\/[^/]+$/,   methods: ["GET", "DELETE"] },
  { re: /^\/api\/v2\/tailnet\/[^/]+\/devices$/,       methods: ["GET"] },
  { re: /^\/api\/v2\/device\/[^/]+\/routes$/,         methods: ["GET", "POST"] },
];

const permitted = (pathname, method) =>
  ALLOWED.some((r) => r.re.test(pathname) && r.methods.includes(method));

const json = (obj, statusCode) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(obj),
});

async function relay(name, args, fetchImpl = fetch) {
  const http = args.http || {};
  const method = (http.method || "GET").toUpperCase();
  const pathname = "/api/v2/" + name + (http.path || "");

  if (!permitted(pathname, method)) {
    return json({ message: `yvpn-proxy: ${method} ${pathname} is not on the allowlist` }, 403);
  }

  const headers = http.headers || {};
  const auth = headers.authorization;
  if (!auth) return json({ message: "yvpn-proxy: missing Authorization header" }, 401);

  let body;
  if (!["GET", "HEAD"].includes(method) && http.body) {
    body = http.isBase64Encoded ? Buffer.from(http.body, "base64").toString("utf8") : http.body;
  }

  const query = http.queryString ? "?" + http.queryString : "";
  let res;
  try {
    // Forward the bearer token and body, and nothing else.
    res = await fetchImpl(UPSTREAM + pathname + query, {
      method,
      headers: {
        "Authorization": auth,
        "Content-Type": headers["content-type"] || "application/json",
        "Accept": "application/json",
      },
      body,
    });
  } catch (e) {
    return json({ message: "yvpn-proxy: upstream unreachable: " + e.message }, 502);
  }

  const text = await res.text();
  const out = { statusCode: res.status, headers: { "Content-Type": res.headers.get("content-type") || "application/json" } };
  if (text) out.body = text;
  return out;
}

module.exports = { relay, permitted, ALLOWED };
