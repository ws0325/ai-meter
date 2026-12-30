package main

import (
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Release URLs are derived locally, never supplied by an update manifest.
const (
	releaseBase   = "https://github.com/ws0325/argus-ai-usage/releases/"
	releaseKey    = "VpxCB1z3H5L7Ywr84FYvDLPRlVmfeSsic3N2ndCAHGY="
	maxInstaller  = 256 << 20
	checkInterval = 24 * time.Hour
	manifestLimit = 16 << 10
)

var releaseVersion = "dev" // set at link time
var invalidUpdate = errors.New("invalid QuotaWink update")
var stableVersion = regexp.MustCompile("^(0|[1-9][0-9]{0,8})[.](0|[1-9][0-9]{0,8})[.](0|[1-9][0-9]{0,8})$")

type asset struct {
	Size   int64  `json:"size"`
	SHA256 string `json:"sha256"`
}
type manifest struct {
	Product string           `json:"product"`
	Version string           `json:"version"`
	Files   map[string]asset `json:"files"`
}
type upgrade struct {
	Version, Variant, Path string
	asset
}

func newer(next, current string) (bool, error) {
	a, b := stableVersion.FindStringSubmatch(next), stableVersion.FindStringSubmatch(current)
	if a == nil || b == nil {
		return false, invalidUpdate
	}
	for i := 1; i < 4; i++ {
		x, _ := strconv.Atoi(a[i])
		y, _ := strconv.Atoi(b[i])
		if x != y {
			return x > y, nil
		}
	}
	return false, nil
}

func selectUpgrade(data []byte, publicKey ed25519.PublicKey, current, variant string) (*upgrade, error) {
	var signed struct{ Payload, Signature []byte }
	if json.Unmarshal(data, &signed) != nil || len(publicKey) != ed25519.PublicKeySize ||
		!ed25519.Verify(publicKey, signed.Payload, signed.Signature) {
		return nil, invalidUpdate
	}
	var m manifest
	if json.Unmarshal(signed.Payload, &m) != nil || m.Product != "ws0325/argus-ai-usage/windows/v1" {
		return nil, invalidUpdate
	}
	ok, err := newer(m.Version, current)
	if !ok {
		return nil, err
	}
	switch variant {
	case "x64", "arm64", "x86", "Universal":
	default:
		return nil, invalidUpdate
	}
	file := m.Files[variant]
	sum, err := hex.DecodeString(file.SHA256)
	if err != nil || len(sum) != sha256.Size || file.Size < 1 || file.Size > maxInstaller {
		return nil, invalidUpdate
	}
	return &upgrade{Version: m.Version, Variant: variant, asset: file}, nil
}

func (u upgrade) name() string {
	return "Argus-AI-Usage-" + u.Version + "-Windows-" + u.Variant + ".exe"
}
func (u upgrade) matches(src io.Reader, dst io.Writer) bool {
	digest := sha256.New()
	n, err := io.Copy(io.MultiWriter(digest, dst), io.LimitReader(src, u.Size+1))
	return err == nil && n == u.Size && hex.EncodeToString(digest.Sum(nil)) == u.SHA256
}
func (u upgrade) stage(ctx context.Context, stream io.Reader, dir string) (*upgrade, error) {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	file, err := os.CreateTemp(dir, ".download-*")
	if err != nil {
		return nil, err
	}
	defer os.Remove(file.Name())
	valid := u.matches(stream, file)
	if err = file.Close(); err != nil {
		return nil, err
	}
	if !valid {
		return nil, invalidUpdate
	}
	if err = ctx.Err(); err != nil {
		return nil, err
	}
	u.Path = filepath.Join(dir, u.name())
	if err = os.Rename(file.Name(), u.Path); err != nil {
		return nil, err
	}
	return &u, nil
}

func releaseClient() *http.Client {
	return &http.Client{
		Timeout: 10 * time.Minute,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			host := req.URL.Hostname()
			if len(via) > 5 || req.URL.Scheme != "https" || req.URL.User != nil || req.URL.Port() != "" ||
				(host != "github.com" && !strings.HasSuffix(host, ".githubusercontent.com")) {
				return invalidUpdate
			}
			return nil
		},
	}
}
func getRelease(ctx context.Context, c *http.Client, url string, max int64) (io.ReadCloser, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Argus-AI-Usage-Updater")
	resp, err := c.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK || resp.ContentLength > max {
		resp.Body.Close()
		return nil, fmt.Errorf("update response %d", resp.StatusCode)
	}
	return resp.Body, nil
}
func checkRelease(ctx context.Context, c *http.Client, publicKey ed25519.PublicKey, current, variant, dir string) (*upgrade, error) {
	return fetchInstaller(ctx, c, publicKey, current, variant, dir, false)
}

// A user-requested change of location uses the signed manifest for the
// installed version, never a downgrade or an arbitrary local executable.
func fetchInstaller(ctx context.Context, c *http.Client, publicKey ed25519.PublicKey, current, variant, dir string, relocate bool) (*upgrade, error) {
	u, err := fetchOffer(ctx, c, publicKey, current, variant, relocate)
	if err != nil || u == nil {
		return nil, err
	}
	return u.download(ctx, c, dir, nil)
}

// The automatic check is intentionally limited to the signed manifest. It
// cannot fetch an EXE, even when the user has automatic checks enabled.
func fetchOffer(ctx context.Context, c *http.Client, publicKey ed25519.PublicKey, current, variant string, relocate bool) (*upgrade, error) {
	data, err := fetchManifest(ctx, c, current, relocate)
	if err != nil {
		return nil, err
	}
	minVersion := current
	if relocate {
		minVersion = "0.0.0"
	}
	u, err := selectUpgrade(data, publicKey, minVersion, variant)
	if relocate && (u == nil || u.Version != current) {
		return nil, invalidUpdate
	}
	return u, err
}

func fetchManifest(ctx context.Context, c *http.Client, current string, relocate bool) ([]byte, error) {
	const limit = manifestLimit
	feed := releaseBase + "latest/download/windows.json"
	if relocate {
		if !stableVersion.MatchString(current) {
			return nil, invalidUpdate
		}
		feed = releaseBase + "download/v" + current + "/windows.json"
	}
	feedCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	body, err := getRelease(feedCtx, c, feed, limit)
	if err != nil {
		return nil, err
	}
	data, err := io.ReadAll(io.LimitReader(body, limit+1))
	body.Close()
	if err != nil || len(data) > limit {
		return nil, invalidUpdate
	}
	return data, nil
}

type downloadProgress struct {
	sent, total int64
	progress    chan<- int
	last        int
}

func (p *downloadProgress) Write(b []byte) (int, error) {
	p.sent += int64(len(b))
	percent := min(99, int(p.sent*100/p.total))
	if percent != p.last {
		select {
		case p.progress <- percent:
			p.last = percent
		default:
		}
	}
	return len(b), nil
}

// Work from a copy of the exact signed offer shown in the window. An update
// published while that dialog is open cannot change the user's selection.
func (u upgrade) download(ctx context.Context, c *http.Client, dir string, progress chan<- int) (*upgrade, error) {
	path := filepath.Join(dir, u.name())
	if f, err := os.Open(path); err == nil {
		valid := u.matches(f, io.Discard)
		f.Close()
		if valid {
			u.Path = path
			return &u, nil
		}
	}
	stream, err := getRelease(ctx, c, releaseBase+"download/v"+u.Version+"/"+u.name(), u.Size)
	if err != nil {
		return nil, err
	}
	defer stream.Close()
	var source io.Reader = stream
	if progress != nil {
		source = io.TeeReader(stream, &downloadProgress{total: u.Size, progress: progress})
	}
	return u.stage(ctx, source, dir)
}

func checkOfficialRelease(ctx context.Context, dir, variant string) (*upgrade, error) {
	key, err := base64.StdEncoding.DecodeString(releaseKey)
	if err != nil {
		return nil, err
	}
	return checkRelease(ctx, releaseClient(), key, releaseVersion, variant, dir)
}
