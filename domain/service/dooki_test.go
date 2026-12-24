package service

import (
	"autossl/domain/model"
	"autossl/infrastructure/acme"
	"autossl/infrastructure/dooki"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"io"
	"math/big"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"golang.org/x/time/rate"
)

type dookiTransport func(*http.Request) (*http.Response, error)

func (roundTrip dookiTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	return roundTrip(req)
}

func TestDookiSync(t *testing.T) {
	wd, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Chdir(t.TempDir()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chdir(wd) })
	if err := dooki.SaveToken("test-token"); err != nil {
		t.Fatal(err)
	}
	dir, transport := acme.CertPath, http.DefaultTransport
	t.Cleanup(func() { acme.CertPath, http.DefaultTransport = dir, transport })
	acme.CertPath = t.TempDir()
	cert := &model.Cert{Code: "test", Domain: "*.Example.com."}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	der, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	keyPEM := pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: der})
	if err := os.WriteFile(acme.File(cert.Domain, cert.Code, ".key"), keyPEM, 0600); err != nil {
		t.Fatal(err)
	}
	issue := func(serial int64) []byte {
		leaf := &x509.Certificate{
			SerialNumber: big.NewInt(serial),
			DNSNames:     []string{"example.com", "*.example.com"},
			NotAfter:     time.Now().Add(time.Hour),
		}
		der, err := x509.CreateCertificate(rand.Reader, leaf, leaf, &key.PublicKey, key)
		if err != nil {
			t.Fatal(err)
		}
		chain := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
		if err := os.WriteFile(acme.File(cert.Domain, cert.Code, ".crt"), chain, 0600); err != nil {
			t.Fatal(err)
		}
		return chain
	}
	chain := issue(1)
	calls, status, body := 0, 403, `{"error":"token_scope_denied","detail":"test-token"}`
	domainCalls := map[string]int{}
	failDomain := ""
	http.DefaultTransport = dookiTransport(func(req *http.Request) (*http.Response, error) {
		calls++
		defer req.Body.Close()
		if req.Method != "POST" || req.URL.String() != "https://dashboard.dooki.cloud/api/v1/integrations/certimate/webhook" ||
			req.Header.Get("Authorization") != "Bearer test-token" || req.Header.Get("Content-Type") != "application/json" {
			t.Fatal("incorrect Dooki request")
		}
		var data map[string]string
		if err := json.NewDecoder(req.Body).Decode(&data); err != nil || data["domain"] == "" ||
			data["cert"] != string(chain) || data["privkey"] != string(keyPEM) {
			t.Fatal("incorrect webhook payload")
		}
		domainCalls[data["domain"]]++
		if data["domain"] == failDomain {
			return &http.Response{StatusCode: 403, Body: http.NoBody}, nil
		}
		header := http.Header{"Location": {"https://example.invalid/"}}
		return &http.Response{StatusCode: status, Header: header, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	ctx := context.Background()
	limiter := dookiSyncRate
	dookiSyncRate = rate.NewLimiter(rate.Inf, 1)
	t.Cleanup(func() { dookiSyncRate = limiter })
	for _, domain := range []string{"", "https://a.example.com", "a.example.com/path", "a..example.com", "uncovered.org", "a.b.example.com"} {
		if _, err := syncDooki(ctx, cert, dookiEnable, domain); err == nil || calls != 0 {
			t.Fatalf("invalid or uncovered target %q", domain)
		}
	}
	for _, failure := range []int{403, 307, 429, 200} {
		status = failure
		if _, err := syncDooki(ctx, cert, dookiEnable, "example.com"); err == nil || strings.Contains(err.Error(), "test-token") {
			t.Fatalf("expected a sanitized upload error for status %d", failure)
		}
		if _, err := syncDooki(ctx, cert, dookiAuto, ""); err != nil {
			t.Fatal("a failed first upload must not enable automatic sync")
		}
	}
	calls = 0
	status, body = 200, `{"ok":true,"changed":false}`
	if _, err := syncDooki(ctx, cert, dookiManual, "example.com"); err != nil || calls != 1 {
		t.Fatalf("one-time upload failed: %v", err)
	}
	if _, err := os.Stat(dookiPath(cert.Code)); !os.IsNotExist(err) {
		t.Fatal("one-time upload enabled automatic sync")
	}
	calls = 0
	if changed, err := syncDooki(ctx, cert, dookiEnable, "example.com"); err != nil || changed || calls != 1 {
		t.Fatalf("idempotent upload failed: %v", err)
	}
	other := &model.Cert{Code: "other", Domain: "other.example.org"}
	if _, err := syncDooki(ctx, other, dookiAuto, ""); err != nil || calls != 1 {
		t.Fatal("enabling one domain affected another domain")
	}
	if _, err := syncDooki(ctx, cert, dookiAuto, ""); err != nil || calls != 1 {
		t.Fatal("unchanged certificate uploaded automatically")
	}
	chain = issue(2)
	body = `{"ok":true,"changed":true}`
	if err := dooki.RemoveToken(); err != nil {
		t.Fatal(err)
	}
	if _, err := syncDooki(ctx, cert, dookiAuto, ""); err != nil || calls != 1 {
		t.Fatal("missing token must pause automatic sync")
	}
	if _, err := syncDooki(ctx, cert, dookiManual, "example.com"); err != dooki.ErrToken || calls != 1 {
		t.Fatal("missing token must block manual upload")
	}
	if err := dooki.SaveToken("test-token"); err != nil {
		t.Fatal(err)
	}
	if changed, err := syncDooki(ctx, cert, dookiAuto, ""); err != nil || !changed || calls != 2 {
		t.Fatalf("renewal sync failed: %v", err)
	}
	if _, err := syncDooki(ctx, cert, dookiDisable, "example.com"); err != nil || calls != 2 {
		t.Fatalf("disabling sync failed: %v", err)
	}
	chain = issue(3)
	if _, err := syncDooki(ctx, cert, dookiAuto, ""); err != nil || calls != 2 {
		t.Fatal("disabled domain uploaded a renewed certificate")
	}
	domainCalls = map[string]int{}
	if err := os.WriteFile(dookiPath(cert.Code), []byte(strings.Repeat("a", 64)), 0600); err != nil {
		t.Fatal(err)
	}
	for _, target := range []string{" A.Example.com. ", "b.example.com", "a.example.com"} {
		if _, err := syncDooki(ctx, cert, dookiEnable, target); err != nil {
			t.Fatal(err)
		}
	}
	if domainCalls["a.example.com"] != 1 || domainCalls["b.example.com"] != 1 {
		t.Fatalf("expected two distinct remote targets, got %v", domainCalls)
	}
	chain = issue(4)
	failDomain = "a.example.com"
	if _, err := syncDooki(ctx, cert, dookiAuto, ""); err == nil {
		t.Fatal("expected a partial sync failure")
	}
	failDomain = ""
	if _, err := syncDooki(ctx, cert, dookiAuto, ""); err != nil {
		t.Fatal(err)
	}
	if domainCalls["example.com"] != 1 || domainCalls["a.example.com"] != 3 || domainCalls["b.example.com"] != 2 {
		t.Fatalf("unexpected legacy, renewal or retry targets: %v", domainCalls)
	}
	if _, err := syncDooki(ctx, cert, dookiDisable, "a.example.com"); err != nil {
		t.Fatal(err)
	}
	chain = issue(5)
	if _, err := syncDooki(ctx, cert, dookiAuto, ""); err != nil {
		t.Fatal(err)
	}
	if domainCalls["example.com"] != 2 || domainCalls["a.example.com"] != 3 || domainCalls["b.example.com"] != 3 {
		t.Fatalf("unexpected targets after removal: %v", domainCalls)
	}
	calls = 0
	if err := os.WriteFile(acme.File(cert.Domain, cert.Code, ".key"), []byte("invalid"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := syncDooki(ctx, cert, dookiManual, "example.com"); err == nil || calls != 0 {
		t.Fatal("invalid private key sent to Dooki")
	}
}
