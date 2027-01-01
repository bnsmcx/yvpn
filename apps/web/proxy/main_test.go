package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// fakeTailscale records what reaches "Tailscale" and answers 200.
type seen struct{ method, path, rawPath, query, auth, body string }

func startRelay(t *testing.T) (*httptest.Server, *[]seen) {
	t.Helper()
	var got []seen
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		got = append(got, seen{r.Method, r.URL.Path, r.URL.EscapedPath(), r.URL.RawQuery, r.Header.Get("Authorization"), string(b)})
		w.Header().Set("Content-Type", "application/json")
		io.WriteString(w, `{"ok":true}`)
	}))
	t.Cleanup(ts.Close)
	old := upstream
	upstream = ts.URL
	t.Cleanup(func() { upstream = old })

	mux := http.NewServeMux()
	mux.Handle("/api/", proxyHandler(ts.Client()))
	relay := httptest.NewServer(mux)
	t.Cleanup(relay.Close)
	return relay, &got
}

func do(t *testing.T, base, method, rawPath, body string, auth bool) *http.Response {
	t.Helper()
	req, err := http.NewRequest(method, base+rawPath, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if auth {
		req.Header.Set("Authorization", "Bearer tskey-api-test")
	}
	res, err := http.DefaultTransport.RoundTrip(req) // no redirect following
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	return res
}

func TestForwardsEachAllowlistedCall(t *testing.T) {
	relay, got := startRelay(t)
	cases := []struct{ method, path string }{
		{"GET", "/api/v2/tailnet/-/keys"},
		{"POST", "/api/v2/tailnet/-/keys"},
		{"GET", "/api/v2/tailnet/-/keys/k1"},
		{"DELETE", "/api/v2/tailnet/-/keys/k1"},
		{"GET", "/api/v2/tailnet/-/devices"},
		{"GET", "/api/v2/device/n1/routes"},
		{"POST", "/api/v2/device/n1/routes"},
	}
	for _, c := range cases {
		*got = nil
		res := do(t, relay.URL, c.method, c.path+"?all=true", `{"a":1}`, true)
		if res.StatusCode != 200 || len(*got) != 1 {
			t.Fatalf("%s %s: status %d, %d upstream calls", c.method, c.path, res.StatusCode, len(*got))
		}
		g := (*got)[0]
		if g.method != c.method || g.path != c.path || g.query != "all=true" || g.auth != "Bearer tskey-api-test" {
			t.Errorf("%s %s reached upstream as %+v", c.method, c.path, g)
		}
	}
}

func TestNeverForwardsAPathOffTheAllowlist(t *testing.T) {
	relay, got := startRelay(t)
	for _, p := range []string{
		"/api/v2/device/ID%3Fx/routes",
		"/api/v2/device/ID%23x/routes",
		"/api/v2/tailnet/-/keys/..%2F..%2F..%2Fdevice%2F1",
		"/api/v2/tailnet/-/keys/a%5Cb",
		"/api/v2/tailnet/-/keys/%2e%2e",
		"/api/v2/tailnet/-/acl",
	} {
		*got = nil
		do(t, relay.URL, "GET", p, "", true)
		do(t, relay.URL, "DELETE", p, "", true)
		// Anything that gets through must reach upstream exactly as sent.
		for _, g := range *got {
			if !permitted(g.rawPath, g.method) || g.rawPath != p {
				t.Errorf("%s reached upstream as %s %s (raw %s)", p, g.method, g.path, g.rawPath)
			}
		}
	}
}

func TestRefusesWithoutAuthorization(t *testing.T) {
	relay, got := startRelay(t)
	if res := do(t, relay.URL, "GET", "/api/v2/tailnet/-/devices", "", false); res.StatusCode != 401 {
		t.Errorf("status %d, want 401", res.StatusCode)
	}
	if len(*got) != 0 {
		t.Errorf("reached upstream without a token")
	}
}

func TestRefusesOffTheAllowlist(t *testing.T) {
	relay, got := startRelay(t)
	if res := do(t, relay.URL, "GET", "/api/v2/tailnet/-/acl", "", true); res.StatusCode != 403 {
		t.Errorf("status %d, want 403", res.StatusCode)
	}
	if len(*got) != 0 {
		t.Errorf("reached upstream")
	}
}

func TestPermittedRefusesEncodedSlashesAndDotSegments(t *testing.T) {
	for _, p := range []string{"/api/v2/tailnet/-/keys/a%2Fb", "/api/v2/tailnet/-/keys/a%5cb",
		"/api/v2/device/%2e%2e/routes", "/api/v2/device/../routes", "/api/v2/device/%2E/routes", "/api/v2/tailnet/./keys"} {
		if permitted(p, "GET") {
			t.Errorf("permitted(%q)", p)
		}
	}
}
