package acme

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/rsa"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"go.uber.org/zap"
)

var ErrKeyFamilyConflict = errors.New("another certificate for this domain already uses the selected key family")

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

func Rekey(name, code, keyLength string, old *x509.Certificate, report func(string)) error {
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
	active := domainDir(name, code)
	dir := name
	if strings.HasPrefix(keyLength, "ec-") {
		dir += "_ecc"
	}
	target := filepath.Join(filepath.Dir(active), dir)
	if target != active {
		if _, err := os.Lstat(target); err == nil {
			return ErrKeyFamilyConflict
		} else if !os.IsNotExist(err) {
			return err
		}
	}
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

	if err := issue(name, domains, keyLength, version, report); err != nil {
		return err
	}
	state := filepath.Join(version, dir)
	prefix := filepath.Join(state, code)
	if err := install(name, prefix, keyLength, version); err != nil {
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
	if !matchesKeyLength(leaf, keyLength) || bytes.Equal(old.RawSubjectPublicKeyInfo, leaf.RawSubjectPublicKeyInfo) {
		return errors.New("the reissued certificate must have a new key of the selected algorithm and size")
	}
	if !sameDNSNames(old.DNSNames, leaf.DNSNames) {
		return errors.New("the reissued certificate has different DNS names")
	}

	previous, _ := os.Readlink(active)
	if err := activateRekey(active, target, state); err != nil {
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

func matchesKeyLength(cert *x509.Certificate, keyLength string) bool {
	switch key := cert.PublicKey.(type) {
	case *ecdsa.PublicKey:
		return keyLength == "ec-"+strconv.Itoa(key.Curve.Params().BitSize)
	case *rsa.PublicKey:
		return keyLength == strconv.Itoa(key.N.BitLen())
	default:
		return false
	}
}

func activateRekey(active, target, state string) error {
	stage, err := os.MkdirTemp(filepath.Dir(active), ".rekey-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	if active != target {
		if err := os.Symlink(state, target); err != nil {
			if os.IsExist(err) {
				return ErrKeyFamilyConflict
			}
			return err
		}
		if err := os.Rename(active, filepath.Join(stage, "old")); err != nil && !os.IsNotExist(err) {
			return errors.Join(err, os.Remove(target))
		}
		return nil
	}
	link := filepath.Join(stage, "next")
	if err := os.Symlink(state, link); err != nil {
		return err
	}
	err = os.Rename(link, active)
	if info, statErr := os.Lstat(active); err != nil && statErr == nil && info.IsDir() {
		return replaceLegacyDir(link, active)
	}
	return err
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
