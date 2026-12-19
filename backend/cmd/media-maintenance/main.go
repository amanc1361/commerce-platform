package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"time"

	"commerce-platform/backend/internal/mediamaintenance"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	action := flag.String("action", "report", "report, quarantine, restore, purge")
	key := flag.String("key", "", "generated relative storage key")
	apply := flag.Bool("apply", false, "perform the selected operation")
	flag.Parse()
	err := execute(*action, *key, *apply)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
func execute(action, key string, apply bool) error {
	root := os.Getenv("MEDIA_ROOT")
	if root == "" {
		root = "/data/media"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	db, err := pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		return err
	}
	defer db.Close()
	service := mediamaintenance.Service{DB: db, Root: root}
	if action == "report" {
		items, err := service.Report(ctx)
		if err != nil {
			return err
		}
		return json.NewEncoder(os.Stdout).Encode(items)
	}
	if !apply {
		return fmt.Errorf("mutations require --apply and a reviewed --key")
	}
	return service.Change(ctx, action, key)
}
