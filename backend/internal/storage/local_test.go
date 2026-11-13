package storage

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLocalSaveAndResolve(t *testing.T) {
	store, err := NewLocal(t.TempDir(), "https://example.test/media", 1024)
	if err != nil {
		t.Fatal(err)
	}
	png := []byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0}
	object, err := store.Save(context.Background(), bytes.NewReader(png))
	if err != nil {
		t.Fatal(err)
	}
	if object.MIMEType != "image/png" || !strings.HasSuffix(object.Key, ".png") {
		t.Fatalf("unexpected object: %#v", object)
	}
	path, err := store.Resolve(object.Key)
	if err != nil {
		t.Fatal(err)
	}
	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(content, png) {
		t.Fatal("stored content differs from input")
	}
}

func TestLocalRejectsUnsafeAndOversizedInput(t *testing.T) {
	store, err := NewLocal(t.TempDir(), "http://localhost/media", 8)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.Save(context.Background(), strings.NewReader("more than eight bytes")); !errors.Is(err, ErrFileTooLarge) {
		t.Fatalf("expected ErrFileTooLarge, got %v", err)
	}
	if _, err = store.Resolve("../secret"); !errors.Is(err, ErrInvalidKey) {
		t.Fatalf("expected ErrInvalidKey, got %v", err)
	}
}

func TestURLForKeyRequiresManagedFile(t *testing.T) {
	root := t.TempDir()
	store, err := NewLocal(root, "http://localhost:8080/media", 1024)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.MkdirAll(filepath.Join(root, "2026", "11"), 0o750); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(root, "2026", "11", "sample image.png"), []byte("image"), 0o640); err != nil {
		t.Fatal(err)
	}
	url, err := store.URLForKey("2026/11/sample image.png")
	if err != nil {
		t.Fatal(err)
	}
	if url != "http://localhost:8080/media/2026/11/sample%20image.png" {
		t.Fatalf("unexpected URL %q", url)
	}
	if _, err = store.URLForKey("missing.png"); !errors.Is(err, ErrInvalidKey) {
		t.Fatalf("got %v", err)
	}
}
