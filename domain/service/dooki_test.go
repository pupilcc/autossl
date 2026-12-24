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
	http.DefaultTransport = dookiTransport(func(req *http.Request) (*http.Response, error) {
		calls++
		defer req.Body.Close()
		if req.Method != "POST" || req.URL.String() != "https://dashboard.dooki.cloud/api/v1/integrations/certimate/webhook" ||
			req.Header.Get("Authorization") != "Bearer test-token" || req.Header.Get("Content-Type") != "application/json" {
			t.Fatal("incorrect Dooki request")
		}
		var data map[string]string
		if err := json.NewDecoder(req.Body).Decode(&data); err != nil || data["domain"] != "example.com" ||
			data["cert"] != string(chain) || data["privkey"] != string(keyPEM) {
			t.Fatal("incorrect webhook payload")
		}
		header := http.Header{"Location": {"https://example.invalid/"}}
		return &http.Response{StatusCode: status, Header: header, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	ctx := context.Background()
	for _, failure := range []int{403, 307, 429, 200} {
		status = failure
		if _, err := syncDooki(ctx, cert, dookiEnable); err == nil || strings.Contains(err.Error(), "test-token") {
			t.Fatalf("expected a sanitized upload error for status %d", failure)
		}
		if _, err := syncDooki(ctx, cert, dookiAuto); err != nil {
			t.Fatal("a failed first upload must not enable automatic sync")
		}
	}
	calls = 0
	status, body = 200, `{"ok":true,"changed":false}`
	if _, err := syncDooki(ctx, cert, dookiManual); err != nil || calls != 1 {
		t.Fatalf("one-time upload failed: %v", err)
	}
	if _, err := os.Stat(dookiPath(cert.Code)); !os.IsNotExist(err) {
		t.Fatal("one-time upload enabled automatic sync")
	}
	calls = 0
	if changed, err := syncDooki(ctx, cert, dookiEnable); err != nil || changed || calls != 1 {
		t.Fatalf("idempotent upload failed: %v", err)
	}
	other := &model.Cert{Code: "other", Domain: "other.example.org"}
	if _, err := syncDooki(ctx, other, dookiAuto); err != nil || calls != 1 {
		t.Fatal("enabling one domain affected another domain")
	}
	if _, err := syncDooki(ctx, cert, dookiAuto); err != nil || calls != 1 {
		t.Fatal("unchanged certificate uploaded automatically")
	}
	chain = issue(2)
	body = `{"ok":true,"changed":true}`
	if err := dooki.RemoveToken(); err != nil {
		t.Fatal(err)
	}
	if _, err := syncDooki(ctx, cert, dookiAuto); err != nil || calls != 1 {
		t.Fatal("missing token must pause automatic sync")
	}
	if _, err := syncDooki(ctx, cert, dookiManual); err != dooki.ErrToken || calls != 1 {
		t.Fatal("missing token must block manual upload")
	}
	if err := dooki.SaveToken("test-token"); err != nil {
		t.Fatal(err)
	}
	if changed, err := syncDooki(ctx, cert, dookiAuto); err != nil || !changed || calls != 2 {
		t.Fatalf("renewal sync failed: %v", err)
	}
	if _, err := syncDooki(ctx, cert, dookiDisable); err != nil || calls != 2 {
		t.Fatalf("disabling sync failed: %v", err)
	}
	chain = issue(3)
	if _, err := syncDooki(ctx, cert, dookiAuto); err != nil || calls != 2 {
		t.Fatal("disabled domain uploaded a renewed certificate")
	}
	if err := os.WriteFile(acme.File(cert.Domain, cert.Code, ".key"), []byte("invalid"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := syncDooki(ctx, cert, dookiManual); err == nil || calls != 2 {
		t.Fatal("invalid private key sent to Dooki")
	}
}
