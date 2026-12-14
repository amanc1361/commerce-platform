package storage

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
)

// PreserveThemeImage addresses copies by content. Preview and activation must
// independently derive the same URL, even after a worker restart.
func (s *Local) PreserveThemeImage(ctx context.Context, source io.Reader) (string, error) {
	data, err := io.ReadAll(io.LimitReader(source, s.maxBytes+1))
	if err != nil {
		return "", err
	}
	if err = ctx.Err(); err != nil {
		return "", err
	}
	if int64(len(data)) > s.maxBytes {
		return "", ErrFileTooLarge
	}
	mime := http.DetectContentType(data)
	switch mime {
	case "image/png", "image/jpeg", "image/webp", "image/gif":
	default:
		return "", ErrUnsupportedType
	}
	sum := sha256.Sum256(data)
	key := "theme-images/" + hex.EncodeToString(sum[:]) + extensions[mime]
	dst, err := s.Resolve(key)
	if err != nil {
		return "", err
	}
	if err = os.MkdirAll(filepath.Dir(dst), 0750); err != nil {
		return "", err
	}
	temp, err := os.CreateTemp(s.root, ".theme-image-*")
	if err != nil {
		return "", err
	}
	defer os.Remove(temp.Name())
	if err = temp.Chmod(0640); err == nil {
		_, err = temp.Write(data)
	}
	if err == nil {
		err = temp.Sync()
	}
	if closeErr := temp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return "", err
	}
	// Hard-link from the same volume so existing images are never overwritten.
	if err = os.Link(temp.Name(), dst); err != nil {
		if !os.IsExist(err) {
			return "", err
		}
		previous, readErr := os.ReadFile(dst)
		if readErr != nil || !bytes.Equal(previous, data) {
			return "", fmt.Errorf("stored theme image does not match %s", key)
		}
	}
	return "/media/" + key, nil
}
