# Project Structure

| Path | What lives there |
|------|------------------|
| `apps/cli/cmd/tui/` | `yvpn`: `main.go` (entry, `VERSION`, SSH server on :1337), `cli.go` (commands, the create sequence), `dash.go`, `add.go`, `delete.go`, `onboard.go`, `style.go` |
| `apps/cli/cmd/test/` | A bare create/delete harness driven by env tokens (no tests) |
| `apps/cli/pkg/addons/` | Add-on catalog, derived node secrets, cloud-init (held to `testdata/parity`) |
| `apps/cli/pkg/digital_ocean/` | Droplets, regions, sizes, cheapest-size choice (godo) |
| `apps/cli/pkg/tailscale/` | Tailscale API: auth keys, devices, routes; `path.go` for `yvpn path` |
| `apps/node/` | `yvpn-node` (stdlib): `bootstrap`/`serve`, installs Docker + Jellyfin, uploads, conversion, Funnel sharing. See its README |
| `apps/web/index.html` | The whole web app: `const VERSION`, add-on catalog, secrets and cloud-init in JS, dashboard, map, speed test |
| `apps/web/functions/` | The Tailscale relay as DigitalOcean Functions (`project.yml`, `lib/relay.js`, `packages/v2/{tailnet,device}`), `test/relay.test.mjs` |
| `apps/web/proxy/main.go` | Go server: serves the page, relays the Tailscale allowlist (local :8777, or the container in `apps/web/Dockerfile`) |
| `apps/web/proxy/worker.js` | The same as a Cloudflare Worker (`apps/web/wrangler.toml`) |
| `.do/app.yaml`, `apps/web/site.Dockerfile` | App Platform spec (free tier: static site + Functions, `/api` to the relay); `main` deploys on push |
| `apps/web/Dockerfile` | Container image of the Go server, for self-hosting |
| `apps/web/test/` | `e2e.mjs` (mocked APIs), `realstack.mjs` (real agent, Jellyfin, ffmpeg) |
| `apps/web/design/` | Design boards for the console look |
| `testdata/parity/` | Golden add-on catalog, secrets and cloud-init both front ends must produce |
| `.github/workflows/release.yml` | Release on a new version pushed to `main` |
| `Makefile` | `check`, `test`, `version`, `relay`, `e2e`, `realstack`, `build`, `fmt` |
