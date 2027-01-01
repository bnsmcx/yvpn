# Build & Test Commands

Run from the repo root. There is no root `go.mod`: each Go module is built and tested in its own directory.

| Command | Purpose |
|---------|---------|
| `make check` | **Validation**: `make version`, `make test`, `make relay`, `make e2e`. Hard gate. |
| `make test` | `go vet ./...` + `go test ./...` in `apps/cli`, `apps/node`, `apps/web/proxy` |
| `make version` | The release workflow's check: `index.html` `VERSION`, `cmd/tui/main.go` and the `>vX.Y.Z<` stamps agree |
| `make e2e` | `node apps/web/test/e2e.mjs`: the real page in Chromium, both APIs mocked. Screenshots go to `$SHOTS` (`/tmp/yvpn-e2e-shots`). Without node on PATH it runs under `nix-shell -p nodejs_22` |
| `make realstack` | `apps/web/test/realstack.mjs`: real agent, real Jellyfin in Docker, real ffmpeg. Needs Docker, Go, ffmpeg. Not in `check` |
| `make build` | `apps/cli/yvpn`, `apps/node/yvpn-node`, `apps/web/proxy/yvpn-web` (gitignored) |
| `make fmt` | `gofmt -w` each module |

## One-time setup for e2e

```bash
npm install --no-save --no-package-lock playwright   # repo root; node_modules/ is gitignored
npx playwright install chromium
```

Under nix-shell Playwright cannot see the host's libraries, so `make e2e` sets `PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1`; the browser still runs.

## Running things

| Command | What |
|---------|------|
| `cd apps/cli && go run ./cmd/tui tui` | The TUI (`list`, `datacenters`, `create <dc>`, `delete <id>`, `access <id>`, `path`, `ssh`; `--json`) |
| `cd apps/web/proxy && go run .` | The web app and relay on http://localhost:8777 |
| `cd apps/web && npx wrangler deploy` | Deploy the Cloudflare Worker |
| `doctl apps propose --spec .do/app.yaml` | Validate the App Platform spec; `app_is_starter: true` means it's free |
| `doctl apps update <id> --spec .do/app.yaml` | App Platform spec; it deploys `main` on push |
| `make relay` | The Functions relay's tests (`node --test`, no dependencies) |
| `YVPN_JELLYFIN_URL=http://127.0.0.1:8097 go test -run Live -v` | `apps/node` live Jellyfin test (skipped otherwise) |

Real runs need `DIGITAL_OCEAN_TOKEN` and `TAILSCALE_API`, and cost money: delete what you create.

## CI

`.github/workflows/release.yml` on push to `main`: version check, `go test` in `apps/cli`, `go vet` + `go test` in `apps/node`, cross-builds, and a `vX.Y.Z` release when the version is new. CI does not run the e2e, so `make check` is the only place it runs.

## Known

- `gofmt -l apps/cli` lists `cmd/test/main.go` (pre-existing), so `gofmt` is not in the gate yet.
