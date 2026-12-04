//go:build !linux

package acme

import (
	"errors"
	"os"
	"path/filepath"

	"go.uber.org/zap"
)

// The legacy flat download files remain available during this first conversion.
func replaceLegacyDir(link, active string) error {
	backup, err := os.MkdirTemp(filepath.Dir(active), ".previous-")
	if err != nil {
		return err
	}
	old := filepath.Join(backup, "domain")
	if err := os.Rename(active, old); err != nil {
		os.Remove(backup)
		return err
	}
	if err := os.Rename(link, active); err != nil {
		if rollback := os.Rename(old, active); rollback != nil {
			return errors.Join(err, rollback)
		}
		os.Remove(backup)
		return err
	}
	if err := os.RemoveAll(backup); err != nil {
		logger.Warn("remove previous ACME directory", zap.Error(err))
	}
	return nil
}
