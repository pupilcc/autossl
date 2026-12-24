package acme

import (
	"bytes"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"

	"go.uber.org/zap"
)

var CertPath = "./data/cert"

const DefaultKeyLength = "ec-384"

var ErrIncorrectTXTRecord = errors.New("DNS verification returned an incorrect TXT record")

// Cron traverses all domain directories. Keep it out of a manual key replacement.
var renewalLock sync.RWMutex

func ParseKeyLength(value string) (string, error) {
	switch value {
	case "":
		return DefaultKeyLength, nil
	case DefaultKeyLength, "ec-256", "2048", "3072", "4096":
		return value, nil
	default:
		return "", errors.New("unsupported certificate key algorithm")
	}
}

func Issue(name, keyLength string) error {
	return issue(name, []string{name, "*." + name}, keyLength, "")
}

func issue(name string, domains []string, keyLength, certHome string) error {
	dns := os.Getenv("ACME_DNS")
	alias := os.Getenv("ACME_ALIAS")
	if strings.EqualFold(os.Getenv("ACME_ALIAS_PER_DOMAIN"), "true") {
		alias = perDomainAlias(name, alias)
	}

	args := issueArgs(domains, dns, alias, keyLength)
	if certHome != "" {
		args = append(args, "--cert-home", certHome)
	}
	cmd := exec.Command(filepath.Join(usr.HomeDir, ".acme.sh/acme.sh"), args...)
	if strings.EqualFold(os.Getenv("ACME_DEBUG"), "true") {
		cmd.Args = append(cmd.Args, "--debug", "1")
	}

	logger.Info("command", zap.String("Running command:", strings.Join(cmd.Args, " ")))
	err := execIssue(cmd)
	if err != nil {
		logger.Error("acme.Issue() running command failed", zap.String("error:", err.Error()))
		return err
	}
	return nil
}

func issueArgs(domains []string, dns, alias, keyLength string) []string {
	args := []string{"--issue", "--dns", dns}
	for _, domain := range domains {
		args = append(args, "-d", domain)
	}
	for range domains {
		args = append(args, "--challenge-alias", alias)
	}
	return append(args, "--keylength", keyLength)
}

func perDomainAlias(name string, base string) string {
	domain := strings.TrimSuffix(strings.ToLower(name), ".")
	base = strings.TrimSuffix(strings.ToLower(base), ".")
	return strings.TrimPrefix(domain, "*.") + "." + base
}

func Install(name, id, keyLength string) error {
	return install(name, filepath.Join(CertPath, id), keyLength, "")
}

func install(name, prefix, keyLength, certHome string) error {
	args := []string{"--install-cert", "-d", name, "--key-file", prefix + ".key", "--fullchain-file", prefix + ".crt"}
	if strings.HasPrefix(keyLength, "ec-") {
		args = append(args, "--ecc")
	} else {
		args = append(args, "--keylength", keyLength)
	}
	if certHome != "" {
		args = append(args, "--cert-home", certHome)
	}
	cmd := exec.Command(filepath.Join(usr.HomeDir, ".acme.sh/acme.sh"), args...)
	logger.Info("command", zap.String("Running command:", strings.Join(cmd.Args, " ")))
	return execIssue(cmd)
}

func Remove(name, code string) error {
	return os.RemoveAll(domainDir(name, code))
}

func ReadPair(name, code string) ([]byte, []byte, error) {
	renewalLock.RLock()
	defer renewalLock.RUnlock()
	chain, err := os.ReadFile(File(name, code, ".crt"))
	if err != nil {
		return nil, nil, err
	}
	key, err := os.ReadFile(File(name, code, ".key"))
	return chain, key, err
}

func Cron() error {
	renewalLock.Lock()
	defer renewalLock.Unlock()
	cmd := exec.Command(filepath.Join(usr.HomeDir, ".acme.sh/acme.sh"), "--cron", "--home", filepath.Join(usr.HomeDir, ".acme.sh"))
	logger.Info("command", zap.String("Running command:", strings.Join(cmd.Args, " ")))
	return execIssue(cmd)
}

// isCronOperation checks if the command is a cron operation
func isCronOperation(cmd *exec.Cmd) bool {
	return slices.Contains(cmd.Args, "--cron")
}

func execIssue(cmd *exec.Cmd) error {
	header, err := os.CreateTemp("", "autossl-acme-header-*")
	if err != nil {
		return err
	}
	_ = header.Close()
	defer os.Remove(header.Name())

	cmd.Env = append(cmd.Environ(), "HTTP_HEADER="+header.Name())
	var output bytes.Buffer
	stream := io.MultiWriter(os.Stdout, &output)
	cmd.Stdout = stream
	cmd.Stderr = stream
	err = cmd.Run()
	if err != nil {
		if strings.Contains(output.String(), "Incorrect TXT record") {
			return ErrIncorrectTXTRecord
		}
		// Check if this is a cron operation and exit status is 1
		// acme.sh returns exit status 1 when no certificates need renewal during cron
		if isCronOperation(cmd) {
			if exitError, ok := err.(*exec.ExitError); ok && exitError.ExitCode() == 1 {
				logger.Info("acme cron completed - no certificates needed renewal")
				return nil
			}
		}
		logger.Error("cmd.Run() running command failed", zap.String("error:", err.Error()))
	}
	return err
}
