package service

import (
	"autossl/domain/model"
	"autossl/infrastructure/acme"
	"autossl/infrastructure/dooki"
	"autossl/infrastructure/exception"
	"autossl/infrastructure/repository"
	"autossl/infrastructure/util"
	"context"
	"crypto/ecdsa"
	"crypto/md5"
	"crypto/rsa"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"log"
	"mime/multipart"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

// ponytail: process-local locks only; use a distributed lock for multiple replicas.
var certLocks sync.Map
var ErrCertificateBusy = errors.New("another certificate operation is in progress")

func domainLock(domain string) *sync.Mutex {
	lock, _ := certLocks.LoadOrStore(baseDomain(domain), &sync.Mutex{})
	return lock.(*sync.Mutex)
}

func ExistCert(domain string) bool {
	domain = baseDomain(domain)
	repo := repository.GetCertRepo()

	byDomain, err := repo.FindByDomain(domain)
	if err != nil {
		return false
	}
	return byDomain != nil
}

func CreateCert(domain, keyLength string, report func(string)) error {
	domain = baseDomain(domain)
	mutex := domainLock(domain)
	mutex.Lock()
	defer mutex.Unlock()
	return createCert(domain, keyLength, report)
}

func createCert(domain, keyLength string, report func(string)) error {
	if ExistCert(domain) {
		return exception.CertificateExistsErr(domain)
	}

	code := util.GenerateID()
	keyCode := util.GenerateID()
	for keyCode == code {
		keyCode = util.GenerateID()
	}

	err := os.MkdirAll(acme.CertPath, 0755)
	if err != nil {
		return err
	}

	err = acme.Issue(domain, keyLength, report)
	if err != nil {
		return err
	}

	err = acme.Install(domain, code, keyLength)
	if err != nil {
		return err
	}

	repo := repository.GetCertRepo()
	cert := &model.Cert{
		Code:     code,
		CertCode: code,
		KeyCode:  keyCode,
		Domain:   domain,
	}
	err = repo.Create(cert)
	if err != nil {
		return err
	}

	return nil
}

func baseDomain(domain string) string {
	domain = strings.TrimSuffix(strings.ToLower(strings.TrimSpace(domain)), ".")
	return strings.TrimPrefix(domain, "*.")
}

func ImportCert(domainName string, certFile *multipart.FileHeader, keyFile *multipart.FileHeader) error {
	domainName = baseDomain(domainName)
	mutex := domainLock(domainName)
	mutex.Lock()
	defer mutex.Unlock()
	err := createCert(domainName, acme.DefaultKeyLength, nil)
	if err != nil {
		return err
	}

	cert, err := repository.GetCertRepo().FindByDomain(baseDomain(domainName))
	if err != nil {
		return err
	}

	err = uploadFile(cert.Code, certFile, keyFile)
	if err != nil {
		return err
	}

	return nil
}

func ListCert() ([]*model.Cert, error) {
	repo := repository.GetCertRepo()
	list, err := repo.List()
	if err != nil {
		return nil, err
	}

	dm := strings.TrimRight(os.Getenv("DOMAIN"), "/")
	url := dm + "/dl/"
	dookiConfigured := dooki.Configured()
	for _, cert := range list {
		if dookiConfigured {
			state, err := readDookiState(cert)
			if err != nil {
				log.Printf("Dooki sync for %s: %v", cert.Domain, err)
			} else {
				enabled := len(state) > 0
				cert.DookiAutoSync = &enabled
				cert.DookiDomains = dookiDomains(state)
			}
		}
		if leaf := readCertificate(acme.File(cert.Domain, cert.Code, ".crt")); leaf != nil {
			cert.DNSNames = leaf.DNSNames
			cert.Algorithm = keyAlgorithm(leaf)
		}
		cert.Domain = baseDomain(cert.Domain)
		certCode := cert.CertCode
		if certCode == "" {
			certCode = cert.Code
		}
		keyCode := cert.KeyCode
		if keyCode == "" {
			keyCode = cert.Code
		}
		certLink := url + certCode + ".crt"
		keyLink := url + keyCode + ".key"
		cert.Cert = certLink
		cert.Key = keyLink
	}

	return list, nil
}

func DownloadFile(file string) (*os.File, bool, error) {
	code, extension, private, ok := downloadTarget(file)
	if !ok {
		return nil, false, os.ErrNotExist
	}

	repo := repository.GetCertRepo()
	var cert *model.Cert
	var err error
	if private {
		cert, err = repo.FindByKeyCode(code)
	} else {
		cert, err = repo.FindByCertCode(code)
	}
	if err != nil {
		return nil, private, err
	}
	path := acme.File(cert.Domain, cert.Code, extension)
	f, err := os.Open(path)
	if os.IsNotExist(err) {
		// A first key replacement may have retired the flat file since resolving it.
		f, err = os.Open(acme.File(cert.Domain, cert.Code, extension))
	}
	return f, private, err
}

func downloadTarget(file string) (code string, extension string, private bool, ok bool) {
	if code, ok = strings.CutSuffix(file, ".crt"); ok && code != "" {
		return code, ".crt", false, true
	}
	if code, ok = strings.CutSuffix(file, ".key"); ok && code != "" {
		return code, ".key", true, true
	}
	return "", "", false, false
}

func RotateDownloadCode(code string, fileType string) error {
	repo := repository.GetCertRepo()
	cert, err := repo.FindByCode(code)
	if err != nil {
		return err
	}

	certCode := cert.CertCode
	if certCode == "" {
		certCode = cert.Code
	}
	keyCode := cert.KeyCode
	if keyCode == "" {
		keyCode = cert.Code
	}

	newCode := util.GenerateID()
	for newCode == certCode || newCode == keyCode {
		newCode = util.GenerateID()
	}

	if fileType == "crt" {
		return repo.UpdateCertCode(code, newCode)
	}
	return repo.UpdateKeyCode(code, newCode)
}

func readCertificate(path string) *x509.Certificate {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil
	}

	for {
		block, rest := pem.Decode(data)
		if block == nil {
			certificate, err := x509.ParseCertificate(data)
			if err == nil {
				return certificate
			}
			return nil
		}
		data = rest
		if block.Type != "CERTIFICATE" {
			continue
		}
		certificate, err := x509.ParseCertificate(block.Bytes)
		if err == nil && !certificate.IsCA {
			return certificate
		}
	}
}

func keyAlgorithm(cert *x509.Certificate) string {
	switch key := cert.PublicKey.(type) {
	case *ecdsa.PublicKey:
		return "ECDSA " + key.Curve.Params().Name
	case *rsa.PublicKey:
		return fmt.Sprintf("RSA %d", key.N.BitLen())
	default:
		return cert.PublicKeyAlgorithm.String()
	}
}

func lockCertificate(code string) (*model.Cert, func(), error) {
	repo := repository.GetCertRepo()
	cert, err := repo.FindByCode(code)
	if err != nil {
		return nil, nil, err
	}
	mutex := domainLock(cert.Domain)
	if !mutex.TryLock() {
		return nil, nil, ErrCertificateBusy
	}
	if _, err = repo.FindByCode(code); err != nil {
		mutex.Unlock()
		return nil, nil, err
	}
	return cert, mutex.Unlock, nil
}

func RekeyCert(code, keyLength string, report func(string)) error {
	cert, unlock, err := lockCertificate(code)
	if err != nil {
		return err
	}
	defer unlock()
	leaf := readCertificate(acme.File(cert.Domain, code, ".crt"))
	if leaf == nil {
		return errors.New("cannot read the current certificate")
	}
	if err := acme.Rekey(cert.Domain, code, keyLength, leaf, report); err != nil {
		return err
	}
	if _, err := syncDooki(context.Background(), cert, dookiAuto, ""); err != nil {
		return fmt.Errorf("%w: %w", ErrDookiRekey, err)
	}
	return nil
}

func DeleteCert(code string) error {
	var err error
	repo := repository.GetCertRepo()

	byCode, err := repo.FindByCode(code)
	if err != nil {
		return err
	}

	mutex := domainLock(byCode.Domain)
	if !mutex.TryLock() {
		return ErrCertificateBusy
	}
	defer mutex.Unlock()
	if _, err = repo.FindByCode(code); err != nil {
		return err
	}
	err = repo.Delete(code)
	if err != nil {
		return err
	}

	err = acme.Remove(byCode.Domain, code)
	if err != nil {
		return err
	}

	if err = os.RemoveAll(filepath.Join(acme.CertPath, code)); err != nil {
		return err
	}
	err = deleteFiles(code)
	if err != nil {
		return err
	}

	return nil
}

func Etag(file *os.File) (string, error) {
	hash := md5.New()
	if _, err := io.Copy(hash, file); err != nil {
		return "", err
	}
	_, err := file.Seek(0, io.SeekStart)
	return fmt.Sprintf("%x", hash.Sum(nil)), err
}

func deleteFiles(code string) error {
	certPath := filepath.Join(acme.CertPath, code+".crt")
	keyPath := filepath.Join(acme.CertPath, code+".key")

	filePaths := []string{certPath, keyPath}

	for _, filePath := range filePaths {
		err := os.Remove(filePath)
		if err != nil && !os.IsNotExist(err) {
			return err
		}
	}
	return nil
}

func uploadFile(code string, certFile *multipart.FileHeader, keyFile *multipart.FileHeader) error {
	certSrc, err := certFile.Open()
	if err != nil {
		return err
	}
	defer certSrc.Close()

	keySrc, err := keyFile.Open()
	if err != nil {
		return err
	}
	defer keySrc.Close()

	_ = os.MkdirAll(acme.CertPath, 0755)
	certDst, err := os.Create(filepath.Join(acme.CertPath, code+".crt"))
	if err != nil {
		return err
	}
	defer certDst.Close()

	keyDst, err := os.Create(filepath.Join(acme.CertPath, code+".key"))
	if err != nil {
		return err
	}
	defer keyDst.Close()

	if _, err = io.Copy(certDst, certSrc); err != nil {
		return err
	}

	if _, err = io.Copy(keyDst, keySrc); err != nil {
		return err
	}
	return nil
}
