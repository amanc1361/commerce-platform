package torob

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/dysonkala/platform/backend/internal/integrations"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Service struct {
	DB           *pgxpool.Pool
	Integrations *integrations.Service
	Verifier     *TokenVerifier
}

type Settings struct {
	Enabled              bool
	ProductAPIEnabled    bool
	WebhookEnabled       bool
	ShopAPIEnabled       bool
	OrderTrackingEnabled bool
	StoreURL             string
	Domain               string
	WebhookToken         string
	ShopAPIToken         string
}

type credentials struct {
	WebhookToken string `json:"webhook_token"`
	ShopAPIToken string `json:"shop_api_token"`
}

func New(db *pgxpool.Pool, integrationService *integrations.Service) (*Service, error) {
	verifier, err := NewTokenVerifier()
	if err != nil {
		return nil, err
	}
	return &Service{DB: db, Integrations: integrationService, Verifier: verifier}, nil
}

func (s *Service) Settings(ctx context.Context) (Settings, error) {
	view, err := s.Integrations.Get(ctx, "torob")
	if err != nil {
		return Settings{}, err
	}
	result := Settings{
		Enabled:              view.Enabled,
		ProductAPIEnabled:    enabled(view.Config["product_api_enabled"]),
		WebhookEnabled:       enabled(view.Config["webhook_enabled"]),
		ShopAPIEnabled:       enabled(view.Config["shop_api_enabled"]),
		OrderTrackingEnabled: enabled(view.Config["order_tracking_enabled"]),
		StoreURL:             strings.TrimRight(strings.TrimSpace(view.Config["store_url"]), "/"),
		Domain:               strings.TrimSpace(view.Config["domain"]),
	}
	secret, err := s.Integrations.Secret(ctx, "torob")
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return Settings{}, err
	}
	if secret != "" {
		var value credentials
		if err := json.Unmarshal([]byte(secret), &value); err != nil {
			return Settings{}, errors.New("invalid torob credentials")
		}
		result.WebhookToken = value.WebhookToken
		result.ShopAPIToken = value.ShopAPIToken
	}
	return result, nil
}

func enabled(value string) bool {
	parsed, _ := strconv.ParseBool(strings.TrimSpace(value))
	return parsed
}

func (s Settings) ProductURL(slug, variantID string) string {
	base := strings.TrimRight(s.StoreURL, "/") + "/product/" + url.PathEscape(slug)
	if variantID == "" {
		return base
	}
	return base + "?variant=" + url.QueryEscape(variantID)
}

func absoluteURL(origin, value string) string {
	if parsed, err := url.Parse(value); err == nil && parsed.IsAbs() {
		return parsed.String()
	}
	return strings.TrimRight(origin, "/") + "/" + strings.TrimLeft(value, "/")
}

func truncate(value string, max int) string {
	runes := []rune(value)
	if len(runes) <= max {
		return value
	}
	return string(runes[:max])
}

func toman(rial int64) int64 {
	if rial <= 0 {
		return 0
	}
	return rial / 10
}

func retryDelay(attempt int) time.Duration {
	if attempt < 1 {
		attempt = 1
	}
	delay := time.Second * time.Duration(1<<min(attempt-1, 10))
	if delay > 15*time.Minute {
		return 15 * time.Minute
	}
	return delay
}
