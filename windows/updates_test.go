package main

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestStableOnly(t *testing.T) {
	for _, tc := range []struct {
		version   string
		ok, valid bool
	}{
		{"1.5.1", false, true}, {"1.4.9", false, true}, {"1.10.0", true, true}, {"2.0.0", true, true},
		{"1.5.2-beta", false, false}, {"1.05.12", false, false}, {"../2.0.0", false, false}, {"1.0", false, false},
	} {
		ok, err := newer(tc.version, "1.5.1")
		if (err == nil) != tc.valid || ok != tc.ok {
			t.Fatal(tc)
		}
	}
	if key, err := base64.StdEncoding.DecodeString(releaseKey); err != nil || len(key) != ed25519.PublicKeySize {
		t.Fatal("release key")
	}
}

type mockTransport func(*http.Request) (*http.Response, error)

func (f mockTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestSignedUpdates(t *testing.T) {
	key, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	payload := []byte("test installer")
	sign := func(v string, variant string) []byte {
		m := manifest{"ws0325/argus-ai-usage/windows/v1", v, map[string]asset{variant: {int64(len(payload)), fmt.Sprintf("%x", sha256.Sum256(payload))}}}
		data, _ := json.Marshal(m)
		result, _ := json.Marshal(map[string][]byte{"payload": data, "signature": ed25519.Sign(priv, data)})
		return result
	}
	for _, variant := range []string{"Universal", "arm64", "x64", "x86"} {
		data := sign("1.5.2", variant)
		dir := t.TempDir()
		calls := 0
		c := releaseClient()
		c.Transport = mockTransport(func(r *http.Request) (*http.Response, error) {
			calls++
			body := data
			switch r.URL.String() {
			case releaseBase + "latest/download/windows.json", releaseBase + "download/v1.5.2/windows.json":
			case releaseBase + "download/v1.5.2/Argus-AI-Usage-1.5.2-Windows-" + variant + ".exe":
				body = payload
			default:
				t.Fatal(r.URL)
			}
			if r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" {
				t.Fatal("unexpected auth")
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(body))}, nil
		})
		for i := 0; i < 2; i++ {
			u, err := checkRelease(context.Background(), c, key, "1.5.1", variant, dir)
			if err != nil || u == nil || filepath.Base(u.Path) != u.name() {
				t.Fatalf("%s: %v", variant, err)
			}
			for _, bad := range []string{"short", "test installeR", "test installer!"} {
				if _, err := u.stage(context.Background(), strings.NewReader(bad), dir); err == nil {
					t.Fatal("accepted invalid installer")
				}
			}
			got, _ := os.ReadFile(u.Path)
			files, _ := os.ReadDir(dir)
			if !bytes.Equal(got, payload) || len(files) != 1 {
				t.Fatal("corrupt staging")
			}
		}
		if calls != 3 {
			t.Fatal("expected verified reuse on disk")
		}
		if u, err := checkRelease(context.Background(), c, key, "1.5.2", variant, dir); u != nil || err != nil || calls != 4 {
			t.Fatal("equal-version download")
		}
		if _, err := selectUpgrade(data, key, "1.5.1", "bad"); err == nil {
			t.Fatal("unexpected architecture")
		}
		if u, err := fetchInstaller(context.Background(), c, key, "1.5.2", variant, dir, true); err != nil || u == nil || calls != 5 {
			t.Fatal("relocation must reuse verified installer", err)
		}
		data = sign("1.5.1", variant)
		if u, err := fetchInstaller(context.Background(), c, key, "1.5.2", variant, dir, true); u != nil || err == nil {
			t.Fatal("relocation allowed a different version")
		}
		data = sign("1.5.2", variant)
		data[len(data)-10] ^= 1
		if _, err := selectUpgrade(data, key, "1.5.1", variant); err == nil {
			t.Fatal("bad signature")
		}
	}
}
func TestReleaseRedirects(t *testing.T) {
	for _, s := range []string{"http://github.com/repo", "https://github.com.example.org/path", "https://untrusted.example/"} {
		req, _ := http.NewRequest("GET", s, nil)
		if releaseClient().CheckRedirect(req, nil) == nil {
			t.Fatal(s)
		}
	}
}
