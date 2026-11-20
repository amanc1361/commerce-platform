package basalam

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

func (s *Service) SyncParcels(ctx context.Context) (int, error) {
	client, settings, err := s.Client(ctx)
	if err != nil {
		return 0, err
	}
	if !settings.OrderSyncEnabled {
		return 0, ErrDisabled
	}
	count := 0
	cursor := ""
	for pageNumber := 0; pageNumber < 20; pageNumber++ {
		page, pageErr := client.Parcels(ctx, cursor)
		if pageErr != nil {
			return count, pageErr
		}
		for _, raw := range page.Data {
			if err = s.upsertParcel(ctx, raw); err != nil {
				return count, err
			}
			count++
		}
		if page.NextCursor == "" || page.NextCursor == cursor {
			break
		}
		cursor = page.NextCursor
	}
	return count, nil
}

func (s *Service) ProcessWebhookOne(ctx context.Context) (bool, error) {
	var id int64
	var attempts int
	err := s.DB.QueryRow(ctx, `UPDATE basalam_webhook_inbox SET attempts=attempts+1,locked_at=now()
		WHERE id=(SELECT id FROM basalam_webhook_inbox WHERE processed_at IS NULL AND available_at<=now()
		AND (locked_at IS NULL OR locked_at<now()-interval '5 minutes') ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
		RETURNING id,attempts`).Scan(&id, &attempts)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	_, syncErr := s.SyncParcels(ctx)
	if syncErr == nil {
		_, err = s.DB.Exec(ctx, `UPDATE basalam_webhook_inbox SET processed_at=now(),locked_at=NULL,last_error=NULL WHERE id=$1`, id)
		return true, err
	}
	delay := time.Second * time.Duration(1<<min(max(attempts-1, 0), 10))
	if delay > 15*time.Minute {
		delay = 15 * time.Minute
	}
	_, updateErr := s.DB.Exec(ctx, `UPDATE basalam_webhook_inbox SET locked_at=NULL,last_error=$2,available_at=now()+$3::interval WHERE id=$1`, id, syncErr.Error(), delay.String())
	if updateErr != nil {
		return true, errors.Join(syncErr, updateErr)
	}
	return true, syncErr
}

func (s *Service) upsertParcel(ctx context.Context, raw json.RawMessage) error {
	var value struct {
		ID              int64  `json:"id"`
		TotalItemsPrice int64  `json:"total_items_price"`
		CreatedAt       string `json:"created_at"`
		UpdatedAt       string `json:"updated_at"`
		Status          *struct {
			ID    int64  `json:"id"`
			Title string `json:"title"`
			Name  string `json:"name"`
		} `json:"status"`
		Order *struct {
			ID int64 `json:"id"`
		} `json:"order"`
	}
	if json.Unmarshal(raw, &value) != nil || value.ID <= 0 {
		return errors.New("invalid basalam parcel payload")
	}
	var statusID, orderID *int64
	statusTitle := ""
	if value.Status != nil {
		statusID = &value.Status.ID
		statusTitle = value.Status.Title
		if statusTitle == "" {
			statusTitle = value.Status.Name
		}
	}
	if value.Order != nil {
		orderID = &value.Order.ID
	}
	createdAt, _ := time.Parse(time.RFC3339, value.CreatedAt)
	updatedAt, _ := time.Parse(time.RFC3339, value.UpdatedAt)
	var createdValue, updatedValue any
	if !createdAt.IsZero() {
		createdValue = createdAt
	}
	if !updatedAt.IsZero() {
		updatedValue = updatedAt
	}
	_, err := s.DB.Exec(ctx, `INSERT INTO basalam_parcels(basalam_parcel_id,status_id,status_title,order_id,total_items_price,payload,remote_created_at,remote_updated_at)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8)
		ON CONFLICT(basalam_parcel_id) DO UPDATE SET status_id=excluded.status_id,status_title=excluded.status_title,order_id=excluded.order_id,
		total_items_price=excluded.total_items_price,payload=excluded.payload,remote_updated_at=excluded.remote_updated_at,updated_at=now()
		WHERE basalam_parcels.remote_updated_at IS NULL OR excluded.remote_updated_at >= basalam_parcels.remote_updated_at`, value.ID, statusID, statusTitle, orderID, value.TotalItemsPrice, raw, createdValue, updatedValue)
	return err
}

func (s *Service) ReceiveWebhook(ctx context.Context, token string, headers http.Header, body []byte) (bool, error) {
	settings, err := s.Settings(ctx)
	if err != nil {
		return false, err
	}
	if !settings.Enabled || !settings.WebhookEnabled || settings.WebhookSecret == "" {
		return false, ErrDisabled
	}
	expected, supplied := []byte(settings.WebhookSecret), []byte(strings.TrimSpace(token))
	if len(expected) != len(supplied) || subtle.ConstantTimeCompare(expected, supplied) != 1 {
		return false, errors.New("invalid basalam webhook token")
	}
	var payload json.RawMessage
	if !json.Valid(body) {
		return false, errors.New("invalid basalam webhook payload")
	}
	payload = append(payload, body...)
	digest := sha256.Sum256(body)
	headerValues := map[string]string{}
	for _, name := range []string{"User-Agent", "Content-Type", "X-Request-Id", "X-Event-Id"} {
		if value := headers.Get(name); value != "" {
			headerValues[name] = value
		}
	}
	command, err := s.DB.Exec(ctx, `INSERT INTO basalam_webhook_inbox(event_key,headers,payload) VALUES($1,$2,$3) ON CONFLICT(event_key) DO NOTHING`, hex.EncodeToString(digest[:]), headerValues, payload)
	if err != nil {
		return false, err
	}
	return command.RowsAffected() == 1, nil
}

func (s *Service) PrepareParcel(ctx context.Context, parcelID int64) error {
	client, settings, err := s.Client(ctx)
	if err != nil {
		return err
	}
	if !settings.OrderSyncEnabled {
		return ErrDisabled
	}
	if err = client.SetPreparation(ctx, parcelID); err != nil {
		return err
	}
	_, err = s.SyncParcels(ctx)
	return err
}

func (s *Service) PostParcel(ctx context.Context, parcelID, shippingMethod int64, trackingCode string) error {
	client, settings, err := s.Client(ctx)
	if err != nil {
		return err
	}
	if !settings.OrderSyncEnabled {
		return ErrDisabled
	}
	if err = client.SetPosted(ctx, parcelID, shippingMethod, trackingCode); err != nil {
		return err
	}
	_, err = s.SyncParcels(ctx)
	return err
}

func parsePositiveInt64(value string) (int64, error) {
	parsed, err := strconv.ParseInt(strings.TrimSpace(value), 10, 64)
	if err != nil || parsed <= 0 {
		return 0, errors.New("invalid positive identifier")
	}
	return parsed, nil
}
