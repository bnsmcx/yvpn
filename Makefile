.RECIPEPREFIX := >
.PHONY: check test version relay e2e realstack build fmt

# The three Go modules. There is no root go.mod; each is tested on its own.
MODULES := apps/cli apps/node apps/web/proxy
# e2e.mjs writes screenshots here instead of into apps/web/test.
SHOTS ?= /tmp/yvpn-e2e-shots

# The gate: versions agree, go vet and go test in every module, the Functions
# relay tests, then the web app's Playwright e2e. Node if installed, else nixpkgs' through nix-shell, else
# fail: check never skips the e2e.
check: version test relay e2e

test:
>@set -e; for m in $(MODULES); do echo "== $$m"; (cd $$m && go vet ./... && go test ./...); done

# The same check release.yml runs before it cuts a release.
version:
>@v=$$(sed -n 's/^const VERSION = "\(.*\)";$$/\1/p' apps/web/index.html); \
>test -n "$$v" || { echo 'no VERSION constant in apps/web/index.html'; exit 1; }; \
>grep -q "var VERSION = \"$$v\"" apps/cli/cmd/tui/main.go || { echo "apps/cli/cmd/tui/main.go is not $$v"; exit 1; }; \
>grep -q ">v$$v<" apps/web/index.html || { echo "apps/web/index.html console stamps are not v$$v"; exit 1; }; \
>echo "version $$v agrees"

# The Functions relay's tests: node's own runner, no dependencies.
relay:
>@if command -v node >/dev/null; then node --test apps/web/functions/test/*.test.mjs; \
>elif command -v nix-shell >/dev/null; then nix-shell -p nodejs_22 --run 'node --test apps/web/functions/test/*.test.mjs'; \
>else echo 'make relay: needs node, or nix-shell'; exit 1; fi

# Needs `npm install playwright` at the repo root (gitignored) and a Chromium
# from `npx playwright install chromium`. Under nix-shell Playwright cannot see
# the host's libraries, so its host check is skipped; the browser still runs.
e2e:
>@mkdir -p $(SHOTS)
>@if command -v node >/dev/null; then SP=$(SHOTS) node apps/web/test/e2e.mjs; \
>elif command -v nix-shell >/dev/null; then nix-shell -p nodejs_22 --run 'SP=$(SHOTS) PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1 node apps/web/test/e2e.mjs'; \
>else echo 'make e2e: needs node, or nix-shell'; exit 1; fi

# The real watch party: Docker, Go and ffmpeg as well. Not part of check.
realstack:
>node apps/web/test/realstack.mjs

build:
>cd apps/cli && go build -o yvpn ./cmd/tui
>cd apps/node && go build -o yvpn-node .
>cd apps/web/proxy && go build -o yvpn-web .

fmt:
>@for m in $(MODULES); do gofmt -w $$m; done
