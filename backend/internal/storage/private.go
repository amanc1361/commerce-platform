package storage

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"os"
	"path/filepath"
	"regexp"
)

const MaxPrivateBytes int64 = 64 << 20

var privateKeyPattern = regexp.MustCompile(`^[a-f0-9]{32}$`)

// Private assets share the persistent volume, but Resolve never exposes this tree.
func (s *Local) SavePrivate(ctx context.Context, source io.Reader) (Object, error) {
	directory := filepath.Join(s.root, ".private-products")
	if err := os.MkdirAll(directory, 0700); err != nil {
		return Object{}, err
	}
	key, err := randomName()
	if err != nil {
		return Object{}, err
	}
	file, err := os.CreateTemp(directory, ".upload-*")
	if err != nil {
		return Object{}, err
	}
	temp := file.Name()
	defer os.Remove(temp)
	hash := sha256.New()
	size, err := io.Copy(io.MultiWriter(file, hash), io.LimitReader(source, MaxPrivateBytes+1))
	if err == nil {
		err = ctx.Err()
	}
	if err == nil && size == 0 {
		err = ErrEmptyFile
	}
	if err == nil && size > MaxPrivateBytes {
		err = ErrFileTooLarge
	}
	if err == nil {
		err = file.Chmod(0600)
	}
	if err == nil {
		err = file.Sync()
	}
	closeErr := file.Close()
	if err == nil {
		err = closeErr
	}
	if err != nil {
		return Object{}, err
	}
	if err = os.Rename(temp, filepath.Join(directory, key)); err != nil {
		return Object{}, err
	}
	return Object{Key: key, Size: size, SHA256: hex.EncodeToString(hash.Sum(nil)), MIMEType: "application/octet-stream"}, nil
}
func (s *Local) OpenPrivate(key string) (*os.File, error) {
	if !privateKeyPattern.MatchString(key) {
		return nil, ErrInvalidKey
	}
	return os.Open(filepath.Join(s.root, ".private-products", key))
}
func (s *Local) RemovePrivate(key string) error {
	if !privateKeyPattern.MatchString(key) {
		return ErrInvalidKey
	}
	return os.Remove(filepath.Join(s.root, ".private-products", key))
}
