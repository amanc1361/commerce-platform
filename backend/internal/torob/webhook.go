package torob

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

func (s *Service) QueueProduct(ctx context.Context, productID string) error {
	_, err := s.DB.Exec(ctx, `INSERT INTO torob_product_updates(product_id,queued_at,available_at,attempts,locked_at,last_error)
		VALUES($1,now(),now(),0,NULL,NULL)
		ON CONFLICT(product_id) DO UPDATE SET queued_at=now(),available_at=LEAST(torob_product_updates.available_at,now()),locked_at=NULL,last_error=NULL`, productID)
	return err
}

func (s *Service) DispatchWebhook(ctx context.Context) (bool, error) {
	settings, err := s.Settings(ctx)
	if err != nil {
		return false, err
	}
	if !settings.Enabled || !settings.WebhookEnabled || settings.WebhookToken == "" || settings.StoreURL == "" {
		return false, nil
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)
	rows, err := tx.Query(ctx, `SELECT q.product_id::text,q.attempts,(SELECT count(*) FROM product_variants v WHERE v.product_id=q.product_id)
		FROM torob_product_updates q
		WHERE available_at<=now() AND (locked_at IS NULL OR locked_at<now()-interval '5 minutes')
		ORDER BY queued_at FOR UPDATE SKIP LOCKED LIMIT 25`)
	if err != nil {
		return false, err
	}
	productIDs := []string{}
	maxAttempt := 0
	variantCount := 0
	for rows.Next() {
		var id string
		var attempts, variants int
		if err := rows.Scan(&id, &attempts, &variants); err != nil {
			rows.Close()
			return false, err
		}
		if variantCount > 0 && variantCount+variants > 100 {
			break
		}
		if variants > 100 {
			rows.Close()
			cause := errors.New("a product has more than 100 variants and cannot fit in one torob webhook request")
			if _, updateErr := tx.Exec(ctx, `UPDATE torob_product_updates SET attempts=attempts+1,available_at=now()+interval '15 minutes',last_error=$2 WHERE product_id=$1`, id, cause.Error()); updateErr != nil {
				return false, errors.Join(cause, updateErr)
			}
			if commitErr := tx.Commit(ctx); commitErr != nil {
				return false, errors.Join(cause, commitErr)
			}
			return true, cause
		}
		productIDs = append(productIDs, id)
		variantCount += variants
		if attempts > maxAttempt {
			maxAttempt = attempts
		}
	}
	rows.Close()
	if len(productIDs) == 0 {
		return false, tx.Commit(ctx)
	}
	if _, err = tx.Exec(ctx, `UPDATE torob_product_updates SET locked_at=now(),attempts=attempts+1 WHERE product_id::text=ANY($1)`, productIDs); err != nil {
		return false, err
	}
	if err = tx.Commit(ctx); err != nil {
		return false, err
	}

	variantRows, err := s.DB.Query(ctx, `SELECT v.id::text,p.slug FROM product_variants v JOIN products p ON p.id=v.product_id
		WHERE p.id::text=ANY($1) ORDER BY p.id,v.id LIMIT 100`, productIDs)
	if err != nil {
		return true, s.webhookFailed(ctx, productIDs, maxAttempt+1, err)
	}
	items := []map[string]string{}
	for variantRows.Next() {
		var variantID, slug string
		if err := variantRows.Scan(&variantID, &slug); err != nil {
			variantRows.Close()
			return true, s.webhookFailed(ctx, productIDs, maxAttempt+1, err)
		}
		items = append(items, map[string]string{"page_url": settings.ProductURL(slug, variantID), "page_unique": variantID})
	}
	variantRows.Close()
	if len(items) > 0 {
		if err := sendWebhook(ctx, settings.WebhookToken, items); err != nil {
			return true, s.webhookFailed(ctx, productIDs, maxAttempt+1, err)
		}
	}
	_, err = s.DB.Exec(ctx, `DELETE FROM torob_product_updates WHERE product_id::text=ANY($1)`, productIDs)
	return true, err
}

func (s *Service) webhookFailed(ctx context.Context, productIDs []string, attempt int, cause error) error {
	if cause == nil {
		cause = errors.New("torob webhook failed")
	}
	delay := retryDelay(attempt)
	_, err := s.DB.Exec(ctx, `UPDATE torob_product_updates SET locked_at=NULL,last_error=$2,available_at=now()+$3::interval WHERE product_id::text=ANY($1)`, productIDs, cause.Error(), delay.String())
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return errors.Join(cause, err)
	}
	return cause
}

const WebhookInterval = 3100 * time.Millisecond
