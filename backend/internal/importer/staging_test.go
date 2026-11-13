package importer

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestStagingSaveAndDescribe(t *testing.T) {
	staging, err := NewStaging(t.TempDir(), 1024)
	if err != nil {
		t.Fatal(err)
	}
	staged, err := staging.Save(context.Background(), "catalog.json", strings.NewReader(`{"schema_version":1}`))
	if err != nil {
		t.Fatal(err)
	}
	described, err := staging.Describe(staged.Key)
	if err != nil {
		t.Fatal(err)
	}
	if described.Checksum != staged.Checksum || described.Format != "json" || described.Size != staged.Size {
		t.Fatalf("describe mismatch: got %+v want %+v", described, staged)
	}
}

func TestStagingRejectsTraversalAndOversize(t *testing.T) {
	staging, err := NewStaging(t.TempDir(), 4)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = staging.Resolve("../outside.json"); !errors.Is(err, ErrInvalidKey) {
		t.Fatalf("got %v", err)
	}
	if _, err = staging.Save(context.Background(), "x.json", strings.NewReader("12345")); !errors.Is(err, ErrFileTooLarge) {
		t.Fatalf("got %v", err)
	}
	outside := filepath.Join(filepath.Dir(staging.root), "outside.json")
	if err = os.WriteFile(outside, []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	defer os.Remove(outside)
	if _, err = staging.KeyForPath(outside); !errors.Is(err, ErrOutsideStaging) {
		t.Fatalf("got %v", err)
	}
}
