package jobs

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Event struct {
	ID            int64
	Topic         string
	AggregateID   *string
	Payload       json.RawMessage
	Attempts      int
	RetryAttempts int
}

type Handler func(context.Context, Event) error

type Outbox struct {
	db       *pgxpool.Pool
	handlers map[string]Handler
	interval time.Duration
}

func NewOutbox(db *pgxpool.Pool, interval time.Duration) *Outbox {
	if interval <= 0 {
		interval = time.Second
	}
	return &Outbox{db: db, handlers: make(map[string]Handler), interval: interval}
}

func (o *Outbox) Handle(topic string, handler Handler) {
	o.handlers[topic] = handler
}

func (o *Outbox) Run(ctx context.Context) {
	ticker := time.NewTicker(o.interval)
	defer ticker.Stop()
	for {
		for {
			processed, err := o.ProcessOne(ctx)
			if err != nil {
				slog.Error("outbox processing failed", "error", err)
				break
			}
			if !processed {
				break
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (o *Outbox) ProcessOne(ctx context.Context) (bool, error) {
	var event Event
	err := o.db.QueryRow(ctx, `
		UPDATE outbox_events
		SET locked_at = now(), attempts = attempts + 1, retry_attempts = retry_attempts + 1
		WHERE id = (
			SELECT id FROM outbox_events
			WHERE processed_at IS NULL
			  AND suspended_at IS NULL
			  AND available_at <= now()
			  AND (locked_at IS NULL OR locked_at < now() - interval '5 minutes')
			ORDER BY id
			FOR UPDATE SKIP LOCKED
			LIMIT 1
		)
		RETURNING id, topic, aggregate_id::text, payload, attempts, retry_attempts
	`).Scan(&event.ID, &event.Topic, &event.AggregateID, &event.Payload, &event.Attempts, &event.RetryAttempts)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}

	handler, ok := o.handlers[event.Topic]
	if !ok {
		err = fmt.Errorf("no handler registered for topic %q", event.Topic)
	} else {
		err = handler(ctx, event)
	}
	if err == nil {
		_, updateErr := o.db.Exec(ctx, `UPDATE outbox_events SET processed_at=now(),locked_at=NULL,last_error=NULL WHERE id=$1`, event.ID)
		return true, updateErr
	}

	delay := retryDelay(event.RetryAttempts)
	// An unknown financial outcome requires review, never automatic cancellation.
	suspend := event.Topic == "payment.verify" && event.RetryAttempts >= 12
	_, updateErr := o.db.Exec(ctx, `UPDATE outbox_events SET locked_at=NULL,last_error=$2,available_at=now()+$3::interval,
	  suspended_at=CASE WHEN $4 THEN now() ELSE NULL END WHERE id=$1`, event.ID, err.Error(), delay.String(), suspend)
	if updateErr != nil {
		return true, errors.Join(err, updateErr)
	}
	if suspend {
		slog.Error("payment verification requires manual review", "event_id", event.ID, "payment_id", event.AggregateID, "attempts", event.Attempts)
	}
	return true, nil
}

func retryDelay(attempt int) time.Duration {
	if attempt < 1 {
		attempt = 1
	}
	delay := time.Second << min(attempt-1, 10)
	if delay > 15*time.Minute {
		return 15 * time.Minute
	}
	return delay
}
