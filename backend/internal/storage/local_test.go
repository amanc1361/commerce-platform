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

func TestThemeImageIdentityAndCollision(t *testing.T) {
	store, err := NewLocal(t.TempDir(), "/media", 128)
	if err != nil {
		t.Fatal(err)
	}
	save := func(value string) (string, error) {
		return store.PreserveThemeImage(context.Background(), strings.NewReader(value))
	}
	raw := "\x89PNG\r\n\x1a\noriginal"
	path, err := save(raw)
	if err != nil {
		t.Fatal(err)
	}
	if same, err := save(raw); err != nil || same != path {
		t.Fatal(same, err)
	}
	if other, err := save(raw + "other"); err != nil || other == path {
		t.Fatal(other, err)
	}
	if _, err = save("<svg/>"); !errors.Is(err, ErrUnsupportedType) {
		t.Fatal(err)
	}
	if _, err = save(strings.Repeat("x", 129)); !errors.Is(err, ErrFileTooLarge) {
		t.Fatal(err)
	}
	file, err := store.Resolve(strings.TrimPrefix(path, "/media/"))
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(file, []byte("existing"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = save(raw); err == nil {
		t.Fatal("corrupt destination accepted")
	}
	if current, err := os.ReadFile(file); err != nil || string(current) != "existing" {
		t.Fatal("overwritten", err)
	}
}
