package main

import (
	"context"
	"crypto/rand"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"regexp"
	"time"

	"commerce-platform/backend/internal/auth"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	mobile := flag.String("phone", "", "verified Iranian mobile number of the initial administrator")
	username := flag.String("username", "", "username for a new password-only initial administrator")
	flag.Parse()
	if (*mobile == "") == (*username == "") {
		log.Fatal("pass exactly one of --phone or --username")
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
	if *username != "" {
		if !regexp.MustCompile("^[a-z0-9_.-]{3,64}$").MatchString(*username) {
			log.Fatal("username must be 3-64 lowercase letters, digits, dots, underscores or hyphens")
		}
		password := rand.Text()
		if err := bootstrapPassword(ctx, db, *username, password); err != nil {
			log.Fatal(err)
		}
		fmt.Println(password)
		return
	}
	phone, err := auth.NormalizeIranianMobile(*mobile)
	if err != nil {
		log.Fatal("pass a valid Iranian mobile number with --phone")
	}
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

func bootstrapPassword(ctx context.Context, db *pgxpool.Pool, username, password string) error {
	tx, err := db.Begin(ctx)
	if err != nil {
		return errors.New("cannot start database transaction")
	}
	defer tx.Rollback(ctx)
	var roleID, userID string
	if err := tx.QueryRow(ctx, "SELECT id::text FROM roles WHERE code='administrator' FOR UPDATE").Scan(&roleID); err != nil {
		return errors.New("administrator role unavailable")
	}
	var assigned bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM user_roles WHERE role_id=$1)", roleID).Scan(&assigned); err != nil {
		return errors.New("cannot read administrator assignments")
	}
	if assigned {
		return errors.New("an administrator already exists")
	}
	if err := tx.QueryRow(ctx, "INSERT INTO users(username,password_hash) VALUES($1,crypt($2,gen_salt('bf',12))) RETURNING id::text", username, password).Scan(&userID); err != nil {
		return errors.New("cannot create password account; check migrations and username availability")
	}
	if _, err := tx.Exec(ctx, "INSERT INTO user_roles(user_id,role_id) VALUES($1,$2)", userID, roleID); err != nil {
		return errors.New("cannot assign administrator role")
	}
	return tx.Commit(ctx)
}
