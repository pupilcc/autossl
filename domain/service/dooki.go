package service

import (
	"autossl/domain/model"
	"autossl/infrastructure/acme"
	"autossl/infrastructure/dooki"
	"autossl/infrastructure/repository"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"slices"
	"time"

	"golang.org/x/time/rate"
)

var (
	ErrDookiState   = errors.New("Dooki accepted the upload but AutoSSL could not save the sync state")
	ErrDookiDisable = errors.New("cannot disable Dooki automatic sync")
	ErrDookiRekey   = errors.New("key replaced but Dooki sync failed")
	dookiSyncRate   = rate.NewLimiter(rate.Every(time.Minute/10), 1)
)

type dookiAction int

const (
	dookiAuto dookiAction = iota
	dookiManual
	dookiEnable
	dookiDisable
)

func dookiPath(code string) string {
	return filepath.Join(acme.CertPath, code, "dooki.sha256")
}

func UploadDooki(ctx context.Context, code string) (bool, error) {
	return runDooki(ctx, code, dookiManual)
}

func SetDookiAutoSync(ctx context.Context, code string, enabled bool) error {
	action := dookiDisable
	if enabled {
		action = dookiEnable
	}
	_, err := runDooki(ctx, code, action)
	return err
}

func runDooki(ctx context.Context, code string, action dookiAction) (bool, error) {
	cert, unlock, err := lockCertificate(code)
	if err != nil {
		return false, err
	}
	defer unlock()
	return syncDooki(ctx, cert, action)
}

func SyncDooki() {
	if !dooki.Configured() {
		return
	}
	certs, err := repository.GetCertRepo().List()
	if err != nil {
		log.Printf("Dooki sync: cannot list certificates: %v", err)
		return
	}
	for _, cert := range certs {
		mutex := domainLock(cert.Domain)
		mutex.Lock()
		_, err := syncDooki(context.Background(), cert, dookiAuto)
		mutex.Unlock()
		if err != nil {
			log.Printf("Dooki sync for %s failed: %v", cert.Domain, err)
		}
	}
}

func syncDooki(ctx context.Context, cert *model.Cert, action dookiAction) (bool, error) {
	path := dookiPath(cert.Code)
	if action == dookiDisable {
		if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
			return false, ErrDookiDisable
		}
		return false, nil
	}
	last, err := os.ReadFile(path)
	if err != nil && !os.IsNotExist(err) {
		return false, errors.New("cannot read Dooki sync state")
	}
	enabled := err == nil
	configured := dooki.Configured()
	if action == dookiAuto && (!enabled || !configured) {
		return false, nil
	}
	if !configured {
		return false, dooki.ErrToken
	}
	chain, key, err := acme.ReadPair(cert.Domain, cert.Code)
	if err != nil {
		return false, errors.New("cannot read the current certificate and private key")
	}
	digest := fmt.Sprintf("%x", sha256.Sum256(chain))
	if action == dookiAuto && string(last) == digest {
		return false, nil
	}
	domain := baseDomain(cert.Domain)
	if domain == "" || len(chain) > 64<<10 || len(key) > 64<<10 {
		return false, dooki.ErrRejected
	}
	pair, err := tls.X509KeyPair(chain, key)
	if err != nil || len(pair.Certificate) > 4 {
		return false, dooki.ErrRejected
	}
	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil || leaf.IsCA || time.Now().Before(leaf.NotBefore) || time.Now().After(leaf.NotAfter) ||
		!slices.ContainsFunc(leaf.DNSNames, func(name string) bool { return baseDomain(name) == domain }) {
		return false, dooki.ErrRejected
	}
	if action == dookiEnable {
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			return false, errors.New("cannot create Dooki sync directory")
		}
	}
	if action == dookiAuto {
		if err := dookiSyncRate.Wait(ctx); err != nil {
			return false, err
		}
	}
	changed, err := dooki.Upload(ctx, domain, chain, key)
	if err != nil || (!enabled && action != dookiEnable) {
		return changed, err
	}
	pending := path + ".tmp"
	defer os.Remove(pending)
	if err := os.WriteFile(pending, []byte(digest), 0600); err != nil {
		return false, ErrDookiState
	}
	if err := os.Rename(pending, path); err != nil {
		return false, ErrDookiState
	}
	return changed, nil
}
