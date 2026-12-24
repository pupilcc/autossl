package dooki

import (
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

const tokenPath = "data/dooki.token"

var (
	ErrInvalidToken = errors.New("enter the Dooki token without the Bearer prefix")
	ErrSettings     = errors.New("cannot access Dooki settings")
	tokenPattern    = regexp.MustCompile(`^[a-zA-Z0-9._~+/-]+=*$`)
)

func Configured() bool {
	info, err := os.Stat(tokenPath)
	return err == nil && info.Mode().IsRegular() && info.Size() > 0
}

func SaveToken(token string) error {
	token = strings.TrimSpace(token)
	if len(token) > 4096 || !tokenPattern.MatchString(token) {
		return ErrInvalidToken
	}
	dir := filepath.Dir(tokenPath)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return ErrSettings
	}
	file, err := os.CreateTemp(dir, ".dooki-*")
	if err != nil {
		return ErrSettings
	}
	defer os.Remove(file.Name())
	_, err = file.WriteString(token)
	if closeErr := file.Close(); err != nil || closeErr != nil {
		return ErrSettings
	}
	if err := os.Rename(file.Name(), tokenPath); err != nil {
		return ErrSettings
	}
	return nil
}

func RemoveToken() error {
	if err := os.Remove(tokenPath); err != nil && !os.IsNotExist(err) {
		return ErrSettings
	}
	return nil
}
