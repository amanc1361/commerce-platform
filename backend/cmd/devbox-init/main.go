// devbox-init configures only a new, empty, local frontend development database.
package main

import (
	"context"
	"log"
	"os"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	if os.Getenv("APP_ENV") != "development" {
		log.Fatal("devbox-init requires APP_ENV=development")
	}
	password := os.Getenv("ADMIN_PASSWORD")
	if len(password) < 12 || len(password) > 72 {
		log.Fatal("ADMIN_PASSWORD must contain 12-72 bytes")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	db, err := pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	tx, err := db.Begin(ctx)
	if err != nil {
		log.Fatal(err)
	}
	defer tx.Rollback(ctx)
	exec := func(sql string, args ...any) {
		if _, err = tx.Exec(ctx, sql, args...); err != nil {
			log.Fatal(err)
		}
	}
	exec(`SELECT pg_advisory_xact_lock(1129270619::bigint)`)
	exec(`CREATE TABLE IF NOT EXISTS frontend_devbox_bootstrap(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton))`)
	var initialized bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM frontend_devbox_bootstrap)`).Scan(&initialized); err != nil {
		log.Fatal(err)
	}
	if initialized {
		log.Print("empty devbox already initialized; existing data preserved")
		return
	}
	var used bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM users) OR EXISTS(SELECT 1 FROM products) OR EXISTS(SELECT 1 FROM orders) OR EXISTS(SELECT 1 FROM categories) OR EXISTS(SELECT 1 FROM content_pages) OR EXISTS(SELECT 1 FROM store_profile)`).Scan(&used); err != nil {
		log.Fatal(err)
	}
	if used {
		log.Fatal("refusing to initialize an existing store; use a separate empty devbox database")
	}
	// Remove migration-provided presentation/shipping defaults in this new local DB.
	exec(`DELETE FROM storefront_templates`)
	exec(`DELETE FROM shipping_methods`)
	exec(`DELETE FROM payment_providers WHERE code='mock'`)
	exec(`UPDATE payment_providers SET is_active=false`)
	var user string
	if err = tx.QueryRow(ctx, `INSERT INTO users(username,password_hash) VALUES('devbox-admin',crypt($1,gen_salt('bf',12))) RETURNING id::text`, password).Scan(&user); err != nil {
		log.Fatal(err)
	}
	exec(`INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='administrator'`, user)
	exec(`INSERT INTO frontend_devbox_bootstrap(singleton) VALUES(true)`)
	if err = tx.Commit(ctx); err != nil {
		log.Fatal(err)
	}
	log.Print("empty devbox configured; only the administrator account was created")
}
