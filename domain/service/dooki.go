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
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"golang.org/x/time/rate"
)

var (
	ErrDookiDomain     = errors.New("enter a valid remote Dooki domain")
	ErrDookiCoverage   = errors.New("the certificate does not cover the remote Dooki domain")
	ErrDookiState      = errors.New("Dooki accepted the upload but AutoSSL could not save the sync state")
	ErrDookiDisable    = errors.New("cannot disable Dooki automatic sync")
	ErrDookiRekey      = errors.New("key replaced but Dooki sync failed")
	dookiDomainPattern = regexp.MustCompile(`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`)
	dookiSyncRate      = rate.NewLimiter(rate.Every(time.Minute/10), 1)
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

func UploadDooki(ctx context.Context, code, domain string) (bool, error) {
	return runDooki(ctx, code, dookiManual, domain)
}

func SetDookiAutoSync(ctx context.Context, code, domain string, enabled bool) error {
	action := dookiDisable
	if enabled {
		action = dookiEnable
	}
	_, err := runDooki(ctx, code, action, domain)
	return err
}

func runDooki(ctx context.Context, code string, action dookiAction, domain string) (bool, error) {
	cert, unlock, err := lockCertificate(code)
	if err != nil {
		return false, err
	}
	defer unlock()
	return syncDooki(ctx, cert, action, domain)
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
		_, err := syncDooki(context.Background(), cert, dookiAuto, "")
		mutex.Unlock()
		if err != nil {
			log.Printf("Dooki sync for %s failed: %v", cert.Domain, err)
		}
	}
}

func validDookiDomain(domain string) bool {
	return len(domain) <= 253 && dookiDomainPattern.MatchString(domain) && net.ParseIP(domain) == nil
}

func readDookiState(cert *model.Cert) (map[string]string, error) {
	state := make(map[string]string)
	data, err := os.ReadFile(dookiPath(cert.Code))
	if os.IsNotExist(err) {
		return state, nil
	}
	if err != nil {
		return nil, errors.New("cannot read Dooki sync state")
	}
	if digest, err := hex.DecodeString(string(data)); err == nil && len(digest) == sha256.Size {
		state[baseDomain(cert.Domain)] = string(data)
	} else if json.Unmarshal(data, &state) != nil || state == nil {
		return nil, errors.New("invalid Dooki sync state")
	}
	for domain := range state {
		if !validDookiDomain(domain) {
			return nil, ErrDookiDomain
		}
	}
	return state, nil
}

func dookiDomains(state map[string]string) []string {
	domains := make([]string, 0, len(state))
	for domain := range state {
		domains = append(domains, domain)
	}
	slices.Sort(domains)
	return domains
}

func saveDookiState(path string, state map[string]string) error {
	if len(state) == 0 {
		return os.Remove(path)
	}
	data, err := json.Marshal(state)
	if err != nil {
		return err
	}
	pending := path + ".tmp"
	defer os.Remove(pending)
	if err := os.WriteFile(pending, data, 0600); err != nil {
		return err
	}
	return os.Rename(pending, path)
}

func syncDooki(ctx context.Context, cert *model.Cert, action dookiAction, domain string) (bool, error) {
	domain = strings.TrimSuffix(strings.ToLower(strings.TrimSpace(domain)), ".")
	if action != dookiAuto && !validDookiDomain(domain) {
		return false, ErrDookiDomain
	}
	state, err := readDookiState(cert)
	if err != nil {
		return false, err
	}
	path := dookiPath(cert.Code)
	if action == dookiDisable {
		if _, exists := state[domain]; !exists {
			return false, nil
		}
		delete(state, domain)
		if err := saveDookiState(path, state); err != nil {
			return false, ErrDookiDisable
		}
		return false, nil
	}
	configured := dooki.Configured()
	if action == dookiAuto && (len(state) == 0 || !configured) {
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
	targets := []string{domain}
	if action == dookiAuto {
		targets = dookiDomains(state)
	}
	if action != dookiManual {
		targets = slices.DeleteFunc(targets, func(target string) bool { return state[target] == digest })
		if len(targets) == 0 {
			return false, nil
		}
	}
	if len(chain) > 64<<10 || len(key) > 64<<10 {
		return false, dooki.ErrRejected
	}
	pair, err := tls.X509KeyPair(chain, key)
	if err != nil || len(pair.Certificate) > 4 {
		return false, dooki.ErrRejected
	}
	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil || leaf.IsCA || time.Now().Before(leaf.NotBefore) || time.Now().After(leaf.NotAfter) {
		return false, dooki.ErrRejected
	}
	if action == dookiEnable {
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			return false, errors.New("cannot create Dooki sync directory")
		}
	}
	var changed, dirty bool
	var syncErr error
	for _, target := range targets {
		if leaf.VerifyHostname(target) != nil {
			syncErr = errors.Join(syncErr, fmt.Errorf("%s: %w", target, ErrDookiCoverage))
			continue
		}
		if action == dookiAuto {
			if err := dookiSyncRate.Wait(ctx); err != nil {
				syncErr = errors.Join(syncErr, err)
				break
			}
		}
		updated, err := dooki.Upload(ctx, target, chain, key)
		if err != nil {
			syncErr = errors.Join(syncErr, fmt.Errorf("%s: %w", target, err))
			continue
		}
		changed = changed || updated
		if _, exists := state[target]; exists || action == dookiEnable {
			state[target] = digest
			dirty = true
		}
	}
	if dirty {
		if err := saveDookiState(path, state); err != nil {
			return false, errors.Join(ErrDookiState, syncErr)
		}
	}
	return changed, syncErr
}
