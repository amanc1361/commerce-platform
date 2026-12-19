package storage

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

var (
	ErrEmptyFile       = errors.New("empty file")
	ErrFileTooLarge    = errors.New("file too large")
	ErrUnsupportedType = errors.New("unsupported media type")
	ErrInvalidKey      = errors.New("invalid storage key")
)

var extensions = map[string]string{
	"image/jpeg":      ".jpg",
	"image/png":       ".png",
	"image/webp":      ".webp",
	"image/gif":       ".gif",
	"application/pdf": ".pdf",
	"video/mp4":       ".mp4",
	"video/webm":      ".webm",
}

type Object struct {
	Key      string `json:"key"`
	URL      string `json:"url"`
	MIMEType string `json:"mime_type"`
	Size     int64  `json:"size"`
	SHA256   string `json:"sha256"`
}

type Local struct {
	root     string
	baseURL  string
	maxBytes int64
}

func NewLocal(root, baseURL string, maxBytes int64) (*Local, error) {
	if maxBytes <= 0 {
		return nil, fmt.Errorf("max media size must be positive")
	}
	abs, err := filepath.Abs(root)
	if err != nil {
		return nil, fmt.Errorf("resolve media root: %w", err)
	}
	if err = os.MkdirAll(abs, 0o750); err != nil {
		return nil, fmt.Errorf("create media root: %w", err)
	}
	return &Local{root: abs, baseURL: strings.TrimRight(baseURL, "/"), maxBytes: maxBytes}, nil
}

func (s *Local) MaxBytes() int64 { return s.maxBytes }

func (s *Local) Save(ctx context.Context, source io.Reader) (Object, error) {
	data, err := io.ReadAll(io.LimitReader(source, s.maxBytes+1))
	if err != nil {
		return Object{}, fmt.Errorf("read media: %w", err)
	}
	if err = ctx.Err(); err != nil {
		return Object{}, err
	}
	if len(data) == 0 {
		return Object{}, ErrEmptyFile
	}
	if int64(len(data)) > s.maxBytes {
		return Object{}, ErrFileTooLarge
	}

	mimeType := http.DetectContentType(data)
	extension, ok := extensions[mimeType]
	if !ok {
		return Object{}, ErrUnsupportedType
	}

	name, err := randomName()
	if err != nil {
		return Object{}, err
	}
	now := time.Now().UTC()
	directory := filepath.Join(s.root, now.Format("2006"), now.Format("01"))
	if err = os.MkdirAll(directory, 0o750); err != nil {
		return Object{}, fmt.Errorf("create media directory: %w", err)
	}
	finalPath := filepath.Join(directory, name+extension)
	temporary, err := os.CreateTemp(s.root, ".upload-*")
	if err != nil {
		return Object{}, fmt.Errorf("create temporary media: %w", err)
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
		return Object{}, fmt.Errorf("persist media: %w", err)
	}
	if err = os.Rename(temporaryPath, finalPath); err != nil {
		return Object{}, fmt.Errorf("publish media: %w", err)
	}

	key, err := filepath.Rel(s.root, finalPath)
	if err != nil {
		return Object{}, fmt.Errorf("build media key: %w", err)
	}
	key = filepath.ToSlash(key)
	sum := sha256.Sum256(data)
	return Object{
		Key:      key,
		URL:      s.baseURL + "/" + strings.Join(encodeSegments(key), "/"),
		MIMEType: mimeType,
		Size:     int64(len(data)),
		SHA256:   hex.EncodeToString(sum[:]),
	}, nil
}

func (s *Local) Resolve(key string) (string, error) {
	key = strings.TrimPrefix(strings.ReplaceAll(key, "\\", "/"), "/")
	if key == "" || strings.ContainsRune(key, '\x00') {
		return "", ErrInvalidKey
	}
	clean := filepath.Clean(filepath.FromSlash(key))
	if clean == "." || clean == ".." || strings.HasPrefix(clean, ".."+string(filepath.Separator)) || filepath.IsAbs(clean) {
		return "", ErrInvalidKey
	}
	for _, segment := range strings.Split(clean, string(filepath.Separator)) {
		if strings.HasPrefix(segment, ".") {
			return "", ErrInvalidKey
		}
	}
	resolved := filepath.Join(s.root, clean)
	relative, err := filepath.Rel(s.root, resolved)
	if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
		return "", ErrInvalidKey
	}
	return resolved, nil
}

// URLForKey returns a public URL only for an existing, locally managed file.
func (s *Local) URLForKey(key string) (string, error) {
	path, err := s.Resolve(key)
	if err != nil {
		return "", err
	}
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() {
		return "", ErrInvalidKey
	}
	normalized := filepath.ToSlash(strings.TrimPrefix(strings.ReplaceAll(key, "\\", "/"), "/"))
	return s.baseURL + "/" + strings.Join(encodeSegments(normalized), "/"), nil
}

func randomName() (string, error) {
	value := make([]byte, 16)
	if _, err := rand.Read(value); err != nil {
		return "", fmt.Errorf("generate media name: %w", err)
	}
	return hex.EncodeToString(value), nil
}

func encodeSegments(key string) []string {
	segments := strings.Split(key, "/")
	for index := range segments {
		segments[index] = url.PathEscape(segments[index])
	}
	return segments
}
