package acme

import "golang.org/x/sys/unix"

func replaceLegacyDir(link, active string) error {
	return unix.Renameat2(unix.AT_FDCWD, link, unix.AT_FDCWD, active, unix.RENAME_EXCHANGE)
}
