package mediamaintenance

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestMediaQuarantinePreservesReferencesAndSupportsRestore(t *testing.T) {
	if os.Getenv("TEST_DATABASE_URL") == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	service := Service{DB: db, Root: t.TempDir()}
	key := "2026/01/" + strings.Repeat("a", 32) + ".png"
	used := "2026/01/" + strings.Repeat("b", 32) + ".png"
	newKey := "2026/01/" + strings.Repeat("c", 32) + ".png"
	for _, name := range []string{key, used, newKey} {
		path := filepath.Join(service.Root, name)
		if err = os.MkdirAll(filepath.Dir(path), 0750); err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(path, []byte(name), 0640); err != nil {
			t.Fatal(err)
		}
		if name != newKey {
			old := time.Now().Add(-31 * 24 * time.Hour)
			if err = os.Chtimes(path, old, old); err != nil {
				t.Fatal(err)
			}
		}
	}
	if _, err = db.Exec(ctx, `INSERT INTO editorial_media_library(url) VALUES($1)`, "/media/"+key); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `INSERT INTO store_profile(profile) VALUES(jsonb_build_object('logo_url',$1::text)) ON CONFLICT(singleton) DO UPDATE SET profile=EXCLUDED.profile`, "/media/"+used); err != nil {
		t.Fatal(err)
	}
	items, err := service.Report(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 1 || items[0].Key != key {
		t.Fatalf("unexpected candidates: %+v", items)
	}
	if err = service.Change(ctx, "quarantine", used); err == nil {
		t.Fatal("referenced image was quarantined")
	}
	if err = service.Change(ctx, "quarantine", newKey); err == nil {
		t.Fatal("recent image was quarantined")
	}
	if err = service.Change(ctx, "quarantine", key); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(filepath.Join(service.Root, key)); !os.IsNotExist(err) {
		t.Fatal("quarantined file is still public")
	}
	if err = service.Change(ctx, "purge", key); err == nil {
		t.Fatal("quarantine retention was skipped")
	}
	if err = service.Change(ctx, "restore", key); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(filepath.Join(service.Root, key)); err != nil || string(data) != key {
		t.Fatalf("restore: %q %v", data, err)
	}
	if err = service.Change(ctx, "quarantine", key); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `UPDATE media_quarantine SET quarantined_at=now()-interval '31 days' WHERE key=$1`, key); err != nil {
		t.Fatal(err)
	}
	if err = service.Change(ctx, "purge", key); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(filepath.Join(service.Root, ".quarantine", key)); !os.IsNotExist(err) {
		t.Fatal("purged bytes remain")
	}
	for _, bad := range []string{"../outside", ".quarantine/x", "2026/01/not-generated.png"} {
		if err = service.Change(ctx, "quarantine", bad); err == nil {
			t.Fatalf("invalid path allowed: %s", bad)
		}
	}
}
