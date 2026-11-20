package main

import (
	"context"
	"errors"
	"flag"
	"log"
	"os"
	"time"

	"github.com/dysonkala/platform/backend/internal/auth"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	mobile := flag.String("phone", "", "verified Iranian mobile number of the initial administrator")
	flag.Parse()
	phone, err := auth.NormalizeIranianMobile(*mobile)
	if err != nil {
		log.Fatal("pass a valid Iranian mobile number with --phone")
	}
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		log.Fatal("DATABASE_URL is required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		log.Fatal("cannot configure database connection")
	}
	defer db.Close()
	if err := bootstrap(ctx, db, phone); err != nil {
		log.Fatal(err)
	}
	log.Print("initial administrator is configured")
}

func bootstrap(ctx context.Context, db *pgxpool.Pool, phone string) error {
	tx, err := db.Begin(ctx)
	if err != nil {
		return errors.New("cannot start database transaction")
	}
	defer tx.Rollback(ctx)

	var roleID string
	err = tx.QueryRow(ctx, "SELECT id::text FROM roles WHERE code='administrator' FOR UPDATE").Scan(&roleID)
	if err != nil {
		return errors.New("administrator role unavailable; check database connectivity and migrations")
	}

	var userID string
	err = tx.QueryRow(ctx, `SELECT id::text FROM users
		WHERE phone=$1 AND is_active AND phone_verified_at IS NOT NULL FOR UPDATE`, phone).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return errors.New("target must first sign in with OTP and have an active account")
	}
	if err != nil {
		return errors.New("cannot look up the target account")
	}

	var alreadyAssigned, anotherAssigned bool
	err = tx.QueryRow(ctx, `SELECT
		EXISTS(SELECT 1 FROM user_roles WHERE role_id=$1 AND user_id=$2),
		EXISTS(SELECT 1 FROM user_roles WHERE role_id=$1 AND user_id<>$2)`, roleID, userID).
		Scan(&alreadyAssigned, &anotherAssigned)
	if err != nil {
		return errors.New("cannot read current administrator assignments")
	}
	if alreadyAssigned {
		return nil
	}
	if anotherAssigned {
		return errors.New("an administrator already exists; use the access management panel")
	}

	if _, err := tx.Exec(ctx, "INSERT INTO user_roles(user_id,role_id) VALUES ($1,$2)", userID, roleID); err != nil {
		return errors.New("cannot assign administrator role")
	}
	if err := tx.Commit(ctx); err != nil {
		return errors.New("cannot commit administrator assignment")
	}
	return nil
}
