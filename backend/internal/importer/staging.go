package importer

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
)

var (
	ErrEmptyFile      = errors.New("empty import file")
	ErrFileTooLarge   = errors.New("import file too large")
	ErrUnsupported    = errors.New("unsupported import format")
	ErrInvalidKey     = errors.New("invalid import storage key")
	ErrOutsideStaging = errors.New("path is outside import staging root")
)

type StagedFile struct {
	Key      string `json:"key"`
	Format   string `json:"format"`
	Size     int64  `json:"size"`
	Checksum string `json:"checksum_sha256"`
}

type Staging struct {
	root     string
	maxBytes int64
}

func NewStaging(root string, maxBytes int64) (*Staging, error) {
	if maxBytes <= 0 {
		return nil, fmt.Errorf("max import size must be positive")
	}
	abs, err := filepath.Abs(root)
	if err != nil {
		return nil, fmt.Errorf("resolve import root: %w", err)
	}
	if err = os.MkdirAll(abs, 0o750); err != nil {
		return nil, fmt.Errorf("create import root: %w", err)
	}
	return &Staging{root: abs, maxBytes: maxBytes}, nil
}

func (s *Staging) MaxBytes() int64 { return s.maxBytes }

func (s *Staging) Save(ctx context.Context, originalName string, source io.Reader) (StagedFile, error) {
	format, extension := detectFormat(originalName)
	if format == "" {
		return StagedFile{}, ErrUnsupported
	}
	data, err := io.ReadAll(io.LimitReader(source, s.maxBytes+1))
	if err != nil {
		return StagedFile{}, fmt.Errorf("read import: %w", err)
	}
	if err = ctx.Err(); err != nil {
		return StagedFile{}, err
	}
	if len(data) == 0 {
		return StagedFile{}, ErrEmptyFile
	}
	if int64(len(data)) > s.maxBytes {
		return StagedFile{}, ErrFileTooLarge
	}
	name, err := randomHex(16)
	if err != nil {
		return StagedFile{}, err
	}
	now := time.Now().UTC()
	directory := filepath.Join(s.root, now.Format("2006"), now.Format("01"))
	if err = os.MkdirAll(directory, 0o750); err != nil {
		return StagedFile{}, fmt.Errorf("create import directory: %w", err)
	}
	temporary, err := os.CreateTemp(s.root, ".import-*")
	if err != nil {
		return StagedFile{}, fmt.Errorf("create temporary import: %w", err)
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)
	if err = temporary.Chmod(0o640); err == nil {
		_, err = temporary.Write(data)
	}
	if err == nil {
		err = temporary.Sync()
	}
	closeErr := temporary.Close()
	if err == nil {
		err = closeErr
	}
	if err != nil {
		return StagedFile{}, fmt.Errorf("persist import: %w", err)
	}
	finalPath := filepath.Join(directory, name+extension)
	if err = os.Rename(temporaryPath, finalPath); err != nil {
		return StagedFile{}, fmt.Errorf("publish import: %w", err)
	}
	key, err := filepath.Rel(s.root, finalPath)
	if err != nil {
		return StagedFile{}, err
	}
	sum := sha256.Sum256(data)
	return StagedFile{Key: filepath.ToSlash(key), Format: format, Size: int64(len(data)), Checksum: hex.EncodeToString(sum[:])}, nil
}

func (s *Staging) Open(key string) (*os.File, error) {
	path, err := s.Resolve(key)
	if err != nil {
		return nil, err
	}
	return os.Open(path)
}

func (s *Staging) Remove(key string) error {
	path, err := s.Resolve(key)
	if err != nil {
		return err
	}
	return os.Remove(path)
}

func (s *Staging) Describe(key string) (StagedFile, error) {
	path, err := s.Resolve(key)
	if err != nil {
		return StagedFile{}, err
	}
	format, _ := detectFormat(path)
	if format == "" {
		return StagedFile{}, ErrUnsupported
	}
	file, err := os.Open(path)
	if err != nil {
		return StagedFile{}, err
	}
	defer file.Close()
	hash := sha256.New()
	size, err := io.Copy(hash, io.LimitReader(file, s.maxBytes+1))
	if err != nil {
		return StagedFile{}, err
	}
	if size == 0 {
		return StagedFile{}, ErrEmptyFile
	}
	if size > s.maxBytes {
		return StagedFile{}, ErrFileTooLarge
	}
	return StagedFile{Key: filepath.ToSlash(key), Format: format, Size: size, Checksum: hex.EncodeToString(hash.Sum(nil))}, nil
}

func (s *Staging) Resolve(key string) (string, error) {
	key = strings.TrimPrefix(strings.ReplaceAll(key, "\\", "/"), "/")
	if key == "" || strings.ContainsRune(key, '\x00') {
		return "", ErrInvalidKey
	}
	clean := filepath.Clean(filepath.FromSlash(key))
	if clean == "." || clean == ".." || strings.HasPrefix(clean, ".."+string(filepath.Separator)) || filepath.IsAbs(clean) {
		return "", ErrInvalidKey
	}
	resolved := filepath.Join(s.root, clean)
	relative, err := filepath.Rel(s.root, resolved)
	if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
		return "", ErrInvalidKey
	}
	return resolved, nil
}

func (s *Staging) KeyForPath(path string) (string, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return "", err
	}
	relative, err := filepath.Rel(s.root, abs)
	if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
		return "", ErrOutsideStaging
	}
	return filepath.ToSlash(relative), nil
}

func detectFormat(name string) (format, extension string) {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".json":
		return "json", ".json"
	case ".csv":
		return "csv", ".csv"
	default:
		return "", ""
	}
}

func randomHex(size int) (string, error) {
	data := make([]byte, size)
	if _, err := rand.Read(data); err != nil {
		return "", fmt.Errorf("generate import name: %w", err)
	}
	return hex.EncodeToString(data), nil
}
