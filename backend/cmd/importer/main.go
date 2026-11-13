package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strconv"

	"github.com/dysonkala/platform/backend/internal/importer"
	"github.com/dysonkala/platform/backend/internal/storage"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	filePath := flag.String("file", "", "JSON or CSV file inside IMPORT_ROOT")
	source := flag.String("source", "", "stable source identifier")
	domain := flag.String("domain", "", "CSV domain")
	dryRun := flag.Bool("dry-run", true, "validate and roll back all changes")
	flag.Parse()
	if *filePath == "" || *source == "" {
		log.Fatal("-file and -source are required")
	}
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		log.Fatal("DATABASE_URL is required")
	}
	importRoot := env("IMPORT_ROOT", "/data/imports")
	maxBytes := envInt64("IMPORT_MAX_BYTES", 50<<20)
	staging, err := importer.NewStaging(importRoot, maxBytes)
	if err != nil {
		log.Fatal(err)
	}
	key, err := staging.KeyForPath(*filePath)
	if err != nil {
		log.Fatalf("file must be inside IMPORT_ROOT: %v", err)
	}
	staged, err := staging.Describe(key)
	if err != nil {
		log.Fatal(err)
	}
	media, err := storage.NewLocal(env("MEDIA_ROOT", "/data/media"), env("MEDIA_BASE_URL", "http://localhost:8080/media"), 25<<20)
	if err != nil {
		log.Fatal(err)
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	service := importer.NewService(db, staging, media)
	job, err := service.CreateJob(ctx, importer.CreateJobInput{
		Source: *source, Domain: *domain, OriginalName: filepath.Base(*filePath), DryRun: *dryRun, Staged: staged,
	})
	if err != nil {
		log.Fatal(err)
	}
	job, runErr := service.Run(ctx, job)
	output, _ := json.MarshalIndent(job, "", "  ")
	fmt.Println(string(output))
	if runErr != nil || job.Status != "completed" {
		os.Exit(1)
	}
}

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func envInt64(key string, fallback int64) int64 {
	value, err := strconv.ParseInt(os.Getenv(key), 10, 64)
	if err != nil || value <= 0 {
		return fallback
	}
	return value
}
