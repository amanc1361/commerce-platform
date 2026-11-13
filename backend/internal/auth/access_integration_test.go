package auth

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAccessManagementLifecycle(t *testing.T) {
	databaseURL := os.Getenv("TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	service := NewAccessService(db)
	suffix := time.Now().UnixNano()
	var adminID, userID string
	if err = db.QueryRow(ctx, `INSERT INTO users(phone,first_name) VALUES($1,'Admin') RETURNING id::text`, fmt.Sprintf("+989%09d", suffix%1_000_000_000)).Scan(&adminID); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, `INSERT INTO users(phone,first_name) VALUES($1,'Member') RETURNING id::text`, fmt.Sprintf("+988%09d", suffix%1_000_000_000)).Scan(&userID); err != nil {
		t.Fatal(err)
	}
	defer db.Exec(ctx, `DELETE FROM users WHERE id=ANY($1::uuid[])`, []string{adminID, userID})
	if _, err = db.Exec(ctx, `INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='administrator'`, adminID); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='customer'`, userID); err != nil {
		t.Fatal(err)
	}
	if err = service.SetUserAccess(ctx, adminID, adminID, UserAccessInput{IsActive: false, Roles: []string{"customer"}}); !errors.Is(err, ErrSelfLockout) {
		t.Fatalf("expected self lockout protection, got %v", err)
	}
	if err = service.SetUserAccess(ctx, userID, adminID, UserAccessInput{IsActive: false, Roles: []string{"customer"}}); !errors.Is(err, ErrLastAdministrator) {
		t.Fatalf("expected last administrator protection, got %v", err)
	}
	roleID, err := service.CreateRole(ctx, RoleInput{Code: fmt.Sprintf("support_%d", suffix%100000), Title: "Support", Permissions: []string{"users.read"}})
	if err != nil {
		t.Fatal(err)
	}
	defer db.Exec(ctx, `DELETE FROM roles WHERE id=$1`, roleID)
	var roleCode string
	if err = db.QueryRow(ctx, `SELECT code FROM roles WHERE id=$1`, roleID).Scan(&roleCode); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `INSERT INTO user_sessions(user_id,refresh_token_hash,expires_at) VALUES($1,$2,now()+interval '1 hour')`, userID, fmt.Sprintf("access-test-%d", suffix)); err != nil {
		t.Fatal(err)
	}
	if err = service.SetUserAccess(ctx, adminID, userID, UserAccessInput{IsActive: true, Roles: []string{roleCode}}); err != nil {
		t.Fatal(err)
	}
	var revoked bool
	if err = db.QueryRow(ctx, `SELECT revoked_at IS NOT NULL FROM user_sessions WHERE user_id=$1`, userID).Scan(&revoked); err != nil || !revoked {
		t.Fatalf("session was not revoked: revoked=%v err=%v", revoked, err)
	}
	if err = service.DeleteRole(ctx, roleID); !errors.Is(err, ErrRoleInUse) {
		t.Fatalf("expected assigned role protection, got %v", err)
	}
	if err = service.SetUserAccess(ctx, adminID, userID, UserAccessInput{IsActive: true, Roles: []string{"customer"}}); err != nil {
		t.Fatal(err)
	}
	if err = service.DeleteRole(ctx, roleID); err != nil {
		t.Fatal(err)
	}
	page, err := service.Users(ctx, "Member", 10, 0)
	if err != nil || page.Total != 1 || len(page.Items) != 1 || page.Items[0].ID != userID {
		t.Fatalf("unexpected user page: %+v err=%v", page, err)
	}
}
