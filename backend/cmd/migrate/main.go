package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		log.Fatal("DATABASE_URL is required")
	}
	directory := os.Getenv("MIGRATIONS_DIR")
	if directory == "" {
		directory = "/app/migrations_v2"
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	conn, err := db.Acquire(ctx)
	if err != nil {
		log.Fatal(err)
	}
	defer conn.Release()
	// One migration runner per database, including the first schema creation.
	if _, err = conn.Exec(ctx, `SELECT pg_advisory_lock(1129270605::bigint)`); err != nil {
		log.Fatal(err)
	}
	defer conn.Exec(ctx, `SELECT pg_advisory_unlock(1129270605::bigint)`)
	if _, err = conn.Exec(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations(version bigint PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())`); err != nil {
		log.Fatal(err)
	}
	// This schema intentionally targets a fresh database. Refuse to silently
	// reinterpret an installation created by the retired importer schema.
	var legacySchema, hasVersions bool
	if err = conn.QueryRow(ctx, `SELECT to_regclass('public.products') IS NOT NULL, EXISTS(SELECT 1 FROM schema_migrations)`).Scan(&legacySchema, &hasVersions); err != nil {
		log.Fatal(err)
	}
	if legacySchema && !hasVersions {
		log.Fatal("existing unversioned catalog detected; the v2 schema requires a fresh PostgreSQL database")
	}
	entries, err := os.ReadDir(directory)
	if err != nil {
		log.Fatal(err)
	}
	names := []string{}
	for _, entry := range entries {
		if !entry.IsDir() && strings.HasSuffix(entry.Name(), ".sql") {
			names = append(names, entry.Name())
		}
	}
	sort.Strings(names)
	for _, name := range names {
		versionText := strings.SplitN(name, "_", 2)[0]
		version, err := strconv.ParseInt(versionText, 10, 64)
		if err != nil {
			log.Fatalf("invalid migration %s", name)
		}
		var applied bool
		if err = conn.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version=$1)`, version).Scan(&applied); err != nil {
			log.Fatal(err)
		}
		if applied {
			continue
		}
		content, err := os.ReadFile(filepath.Join(directory, name))
		if err != nil {
			log.Fatal(err)
		}
		body, err := migrationBody(string(content))
		if err != nil {
			log.Fatalf("migration %s: %v", name, err)
		}
		tx, err := conn.Begin(ctx)
		if err != nil {
			log.Fatal(err)
		}
		if _, err = tx.Exec(ctx, body); err != nil {
			tx.Rollback(ctx)
			log.Fatalf("migration %s: %v", name, err)
		}
		if _, err = tx.Exec(ctx, `INSERT INTO schema_migrations(version) VALUES($1)`, version); err != nil {
			tx.Rollback(ctx)
			log.Fatal(err)
		}
		if err = tx.Commit(ctx); err != nil {
			log.Fatal(err)
		}
		fmt.Printf("applied %s\n", name)
	}
}
