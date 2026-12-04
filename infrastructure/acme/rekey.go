package acme

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"go.uber.org/zap"
)

func domainDir(name, code string) string {
	base := filepath.Join(usr.HomeDir, ".acme.sh", name)
	rsaConfig := filepath.Join(base, name+".conf")
	if _, err := os.Stat(rsaConfig); err == nil {
		if _, err := os.Lstat(base + "_ecc"); os.IsNotExist(err) {
			return base
		}
		// Both key families can have a registration. Match the installed download file.
		config, err := os.ReadFile(rsaConfig)
		if err == nil {
			for _, line := range strings.Split(string(config), "\n") {
				if strings.HasPrefix(line, "Le_RealKeyPath=") && strings.HasSuffix(line, "/"+code+".key'") {
					return base
				}
			}
		}
	}
	return base + "_ecc"
}

func File(name, code, ext string) string {
	registered := domainDir(name, code)
	target, err := os.Readlink(registered)
	parent, absErr := filepath.Abs(filepath.Join(CertPath, code))
	if err == nil && absErr == nil && filepath.Dir(filepath.Dir(target)) == parent {
		return filepath.Join(registered, code+ext)
	}
	return filepath.Join(CertPath, code+ext)
}

func Rekey(name, code string, old *x509.Certificate) error {
	renewalLock.RLock()
	defer renewalLock.RUnlock()

	if name == "" || filepath.Base(name) != name || name == "." || name == ".." {
		return errors.New("invalid managed domain")
	}
	domains := slices.Clone(old.DNSNames)
	i := slices.IndexFunc(domains, func(d string) bool { return strings.EqualFold(d, name) })
	if i < 0 {
		return errors.New("the managed domain is missing from the certificate DNS names")
	}
	domains[0], domains[i] = domains[i], domains[0]
	domains[0] = name
	parent, err := filepath.Abs(filepath.Join(CertPath, code))
	if err != nil {
		return err
	}
	if err := os.MkdirAll(parent, 0700); err != nil {
		return err
	}
	version, err := os.MkdirTemp(parent, "key-")
	if err != nil {
		return err
	}
	published := false
	defer func() {
		if !published {
			os.RemoveAll(version)
		}
	}()

	// A fresh cert-home forces a new private key even when the old key is already P-384.
	if err := issue(name, domains, DefaultKeyLength, version); err != nil {
		return err
	}
	state := filepath.Join(version, name+"_ecc")
	prefix := filepath.Join(state, code)
	if err := install(name, prefix, DefaultKeyLength, version); err != nil {
		return err
	}
	pair, err := tls.LoadX509KeyPair(prefix+".crt", prefix+".key")
	if err != nil {
		return err
	}
	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		return err
	}
	key, ok := leaf.PublicKey.(*ecdsa.PublicKey)
	if !ok || key.Curve != elliptic.P384() || bytes.Equal(old.RawSubjectPublicKeyInfo, leaf.RawSubjectPublicKeyInfo) {
		return errors.New("the reissued certificate must have a new ECDSA P-384 key")
	}
	if !sameDNSNames(old.DNSNames, leaf.DNSNames) {
		return errors.New("the reissued certificate has different DNS names")
	}

	active := domainDir(name, code)
	stage, err := os.MkdirTemp(filepath.Dir(active), ".rekey-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	link := filepath.Join(stage, "next")
	if err := os.Symlink(state, link); err != nil {
		return err
	}
	previous, _ := os.Readlink(active)
	// Downloads and cron follow the same registration. A legacy registration is a
	// non-empty directory, while subsequent rotations only replace a symlink.
	err = os.Rename(link, active)
	if info, statErr := os.Lstat(active); err != nil && statErr == nil && info.IsDir() {
		err = replaceLegacyDir(link, active)
	}
	if err != nil {
		return fmt.Errorf("activate reissued certificate: %w", err)
	}
	published = true
	if previous != "" && filepath.Dir(filepath.Dir(previous)) == parent {
		if err := os.RemoveAll(filepath.Dir(previous)); err != nil {
			logger.Warn("remove previous key directory", zap.Error(err))
		}
	}
	for _, ext := range []string{".crt", ".key"} {
		if err := os.Remove(filepath.Join(CertPath, code+ext)); err != nil && !os.IsNotExist(err) {
			logger.Warn("remove previous certificate file", zap.Error(err))
		}
	}
	return nil
}

func sameDNSNames(a, b []string) bool {
	normalize := func(names []string) []string {
		names = slices.Clone(names)
		for i, name := range names {
			names[i] = strings.ToLower(name)
		}
		slices.Sort(names)
		return names
	}
	return slices.Equal(normalize(a), normalize(b))
}
