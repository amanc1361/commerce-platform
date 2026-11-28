package httpapi

import (
	"context"
	"fmt"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestOutboxRetryPreservesActiveAndCompletedEvents(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	server := &Server{db: db}
	router := chi.NewRouter()
	router.Post("/events/{id}/retry", server.retryOutbox)
	for _, state := range []string{"failed", "running", "completed"} {
		var id int64
		err = db.QueryRow(ctx, `INSERT INTO outbox_events(topic,payload,attempts,last_error,available_at,locked_at,processed_at)
   VALUES('catalog.product.changed','{}',3,'test failure',now()+interval '1 hour',
   CASE WHEN $1='running' THEN now() END,CASE WHEN $1='completed' THEN now() END) RETURNING id`, state).Scan(&id)
		if err != nil {
			t.Fatal(err)
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest("POST", fmt.Sprintf("/events/%d/retry", id), nil))
		want := 409
		if state == "failed" {
			want = 204
		}
		if rec.Code != want {
			t.Fatalf("state=%s status=%d body=%s", state, rec.Code, rec.Body)
		}
		var attempts int
		var ready bool
		if err = db.QueryRow(ctx, "SELECT attempts,available_at<=now() FROM outbox_events WHERE id=$1", id).Scan(&attempts, &ready); err != nil {
			t.Fatal(err)
		}
		if attempts != 3 || ready != (state == "failed") {
			t.Fatalf("state=%s attempts=%d ready=%v", state, attempts, ready)
		}
	}
}
