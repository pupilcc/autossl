package acme

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rsa"
	"crypto/x509"
	"math/big"
	"os"
	"path/filepath"
	"testing"
)

func TestMatchesKeyLength(t *testing.T) {
	keys := map[string]any{
		"ec-256": &ecdsa.PublicKey{Curve: elliptic.P256()},
		"ec-384": &ecdsa.PublicKey{Curve: elliptic.P384()},
		"2048":   &rsa.PublicKey{N: new(big.Int).Lsh(big.NewInt(1), 2047)},
		"3072":   &rsa.PublicKey{N: new(big.Int).Lsh(big.NewInt(1), 3071)},
		"4096":   &rsa.PublicKey{N: new(big.Int).Lsh(big.NewInt(1), 4095)},
	}
	for actual, key := range keys {
		for requested := range keys {
			if matchesKeyLength(&x509.Certificate{PublicKey: key}, requested) != (actual == requested) {
				t.Errorf("incorrect match for %s key and %s request", actual, requested)
			}
		}
	}
}

func TestActivateRekey(t *testing.T) {
	home := t.TempDir()
	rsaDir := filepath.Join(home, "example.com")
	eccDir := rsaDir + "_ecc"
	if err := os.Mkdir(eccDir, 0700); err != nil {
		t.Fatal(err)
	}
	active := eccDir
	for _, target := range []string{rsaDir, rsaDir, eccDir} {
		state := filepath.Join(t.TempDir(), filepath.Base(target))
		if err := os.Mkdir(state, 0700); err != nil {
			t.Fatal(err)
		}
		if err := activateRekey(active, target, state); err != nil {
			t.Fatal(err)
		}
		if got, err := os.Readlink(target); err != nil || got != state {
			t.Fatalf("expected %s to point to %s, got %s, %v", target, state, got, err)
		}
		if _, err := os.Lstat(active); active != target && !os.IsNotExist(err) {
			t.Fatalf("old registration still active at %s", active)
		}
		active = target
	}
	if err := os.Symlink("another-certificate", rsaDir); err != nil {
		t.Fatal(err)
	}
	if err := activateRekey(eccDir, rsaDir, "new"); err == nil {
		t.Fatal("replaced an existing registration")
	}
	if got, _ := os.Readlink(rsaDir); got != "another-certificate" {
		t.Fatal("other registration changed")
	}
	if _, err := os.Stat(eccDir); err != nil {
		t.Fatal("original registration unavailable")
	}
}
