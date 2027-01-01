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

// An encoded slash or backslash is refused outright: no id yVPN sends has one,
// and it would be a path separator to any server that decodes before routing.
const permitted = (pathname, method) =>
  !/%2f|%5c/i.test(pathname) &&
  ALLOWED.some((r) => r.re.test(pathname) && r.methods.includes(method));

const json = (obj, statusCode) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(obj),
});

// Tailscale gets a relay-side answer before the function's 30 s limit kills it.
const UPSTREAM_TIMEOUT_MS = 25000;

async function relay(name, args, fetchImpl = fetch) {
  const http = args.http || {};
  const method = (http.method || "GET").toUpperCase();
  const query = http.queryString ? "?" + http.queryString : "";

  // Check the URL Tailscale will actually be sent, after parsing: the raw path
  // can hide a different one behind `\` or `%2e%2e`, which the URL parser turns
  // into `/` and `..`. (The Worker gets this from new URL(request.url).)
  const target = new URL(UPSTREAM + "/api/v2/" + name + (http.path || "") + query);
  if (target.origin !== UPSTREAM || !permitted(target.pathname, method)) {
    return json({ message: `yvpn-proxy: ${method} ${target.pathname} is not on the allowlist` }, 403);
  }

  const headers = http.headers || {};
  const auth = headers.authorization;
  if (!auth) return json({ message: "yvpn-proxy: missing Authorization header" }, 401);

  let body;
  if (!["GET", "HEAD"].includes(method) && http.body) {
    body = http.isBase64Encoded ? Buffer.from(http.body, "base64").toString("utf8") : http.body;
  }

  let res, text;
  try {
    // Forward the bearer token and body, and nothing else.
    res = await fetchImpl(target.href, {
      method,
      headers: {
        "Authorization": auth,
        "Content-Type": headers["content-type"] || "application/json",
        "Accept": "application/json",
      },
      body,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e) {
    console.log(`${method} ${target.pathname} -> 502 ${e.message}`);
    return json({ message: "yvpn-proxy: upstream unreachable: " + e.message }, 502);
  }
  console.log(`${method} ${target.pathname} -> ${res.status}`);

  const out = { statusCode: res.status, headers: { "Content-Type": res.headers.get("content-type") || "application/json" } };
  if (text) out.body = text;
  return out;
}

module.exports = { relay, permitted, ALLOWED };
