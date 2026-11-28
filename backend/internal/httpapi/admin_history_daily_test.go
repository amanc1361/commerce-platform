package httpapi

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestStaffDailyHistoryTehranBoundaries(t *testing.T) {
	url := os.Getenv("TEST_STAFF_HISTORY_DATABASE_URL")
	if url == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := context.Background()
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	config.MaxConns = 1
	db, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	_, err = db.Exec(ctx, `
 CREATE TEMP TABLE users(id text PRIMARY KEY,first_name text,last_name text,username text,phone text);
 CREATE TEMP TABLE roles(id text PRIMARY KEY,code text);
 CREATE TEMP TABLE user_roles(user_id text,role_id text);
 CREATE TEMP TABLE audit_logs(id int PRIMARY KEY,actor_id text,entity_type text,action text,created_at timestamptz);
 INSERT INTO users VALUES ('a','سارا','احمدی',NULL,NULL),('b','مریم','کریمی',NULL,NULL),('c','مشتری',NULL,NULL,NULL);
 INSERT INTO roles VALUES ('staff','catalog_manager'),('customer','customer');
 INSERT INTO user_roles VALUES ('a','staff'),('b','staff'),('c','customer');
 INSERT INTO audit_logs VALUES
 (1,'a','http_route','admin.post','2026-11-26T20:30:00Z'),
 (2,'a','http_route','admin.patch','2026-11-27T20:29:59Z'),
 (3,'a','http_route','admin.patch','2026-11-27T20:30:00Z'),
 (4,'a','product','history.product','2026-11-27T12:00:00Z'),
 (5,'c','http_route','admin.post','2026-11-27T12:00:00Z');
 `)
	if err != nil {
		t.Fatal(err)
	}
	result := httptest.NewRecorder()
	(&Server{db: db}).adminStaffDailyHistory(result, httptest.NewRequest("GET", "/history/staff-daily?date=2026-11-27", nil))
	var response struct{ Data []staffDailyEntry }
	if result.Code != 200 {
		t.Fatalf("status %d: %s", result.Code, result.Body.String())
	}
	if err = json.Unmarshal(result.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if len(response.Data) != 2 || response.Data[0].Name != "سارا احمدی" || response.Data[0].Count != 2 || response.Data[1].UserID != "b" || response.Data[1].Count != 0 {
		t.Fatalf("unexpected daily report: %+v", response.Data)
	}
}
