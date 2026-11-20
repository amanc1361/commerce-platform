package basalam

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/dysonkala/platform/backend/internal/integrations"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const defaultScopes = "vendor.profile.read vendor.product.read vendor.product.write vendor.parcel.read vendor.parcel.write order-processing"

var ErrDisabled = errors.New("basalam integration is disabled")

type Service struct {
	DB           *pgxpool.Pool
	Integrations *integrations.Service
	HTTP         *http.Client
}

type Settings struct {
	Enabled              bool
	ProductSyncEnabled   bool
	OrderSyncEnabled     bool
	WebhookEnabled       bool
	ClientID             string
	ClientSecret         string
	RedirectURI          string
	Scopes               string
	AccessToken          string
	RefreshToken         string
	TokenType            string
	TokenExpiresAt       time.Time
	VendorID             int64
	VendorTitle          string
	VendorIdentifier     string
	WebhookSecret        string
	WebhookURL           string
	MediaOrigin          string
	WebhookID            int64
	PriceDivisor         int64
	DefaultPreparation   int
	DefaultPackageWeight int
}

type Status struct {
	Enabled           bool       `json:"enabled"`
	Connected         bool       `json:"connected"`
	ReconnectNeeded   bool       `json:"reconnect_needed"`
	VendorID          int64      `json:"vendor_id,omitempty"`
	VendorTitle       string     `json:"vendor_title,omitempty"`
	VendorIdentifier  string     `json:"vendor_identifier,omitempty"`
	TokenExpiresAt    *time.Time `json:"token_expires_at,omitempty"`
	WebhookReady      bool       `json:"webhook_ready"`
	WebhookRegistered bool       `json:"webhook_registered"`
	PendingJobs       int64      `json:"pending_jobs"`
	FailedJobs        int64      `json:"failed_jobs"`
	ImportedParcels   int64      `json:"imported_parcels"`
}

type credentials struct {
	ClientSecret     string `json:"client_secret"`
	AccessToken      string `json:"access_token"`
	RefreshToken     string `json:"refresh_token"`
	TokenType        string `json:"token_type"`
	TokenExpiresAt   string `json:"token_expires_at"`
	VendorID         string `json:"vendor_id"`
	VendorTitle      string `json:"vendor_title"`
	VendorIdentifier string `json:"vendor_identifier"`
	WebhookSecret    string `json:"webhook_secret"`
	WebhookID        string `json:"webhook_id"`
}

func New(db *pgxpool.Pool, integrationService *integrations.Service) *Service {
	return &Service{DB: db, Integrations: integrationService, HTTP: &http.Client{Timeout: 15 * time.Second}}
}

func (s *Service) Settings(ctx context.Context) (Settings, error) {
	view, err := s.Integrations.Get(ctx, "basalam")
	if err != nil {
		return Settings{}, err
	}
	result := Settings{
		Enabled:              view.Enabled,
		ProductSyncEnabled:   boolean(view.Config["product_sync_enabled"]),
		OrderSyncEnabled:     boolean(view.Config["order_sync_enabled"]),
		WebhookEnabled:       boolean(view.Config["webhook_enabled"]),
		ClientID:             strings.TrimSpace(view.Config["client_id"]),
		RedirectURI:          strings.TrimSpace(view.Config["redirect_uri"]),
		WebhookURL:           strings.TrimSpace(view.Config["webhook_url"]),
		MediaOrigin:          strings.TrimRight(strings.TrimSpace(view.Config["media_origin"]), "/"),
		Scopes:               strings.TrimSpace(view.Config["scopes"]),
		PriceDivisor:         positiveInt64(view.Config["price_divisor"], 1),
		DefaultPreparation:   int(nonNegativeInt64(view.Config["preparation_days"], 2)),
		DefaultPackageWeight: int(positiveInt64(view.Config["package_weight_grams"], 500)),
	}
	if result.Scopes == "" {
		result.Scopes = defaultScopes
	}
	secret, err := s.Integrations.Secret(ctx, "basalam")
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return Settings{}, err
	}
	if secret != "" {
		var value credentials
		if json.Unmarshal([]byte(secret), &value) != nil {
			return Settings{}, errors.New("invalid basalam credentials")
		}
		result.ClientSecret = value.ClientSecret
		result.AccessToken = value.AccessToken
		result.RefreshToken = value.RefreshToken
		result.TokenType = value.TokenType
		result.VendorID, _ = strconv.ParseInt(value.VendorID, 10, 64)
		result.VendorTitle = value.VendorTitle
		result.VendorIdentifier = value.VendorIdentifier
		result.WebhookSecret = value.WebhookSecret
		result.WebhookID, _ = strconv.ParseInt(value.WebhookID, 10, 64)
		result.TokenExpiresAt, _ = time.Parse(time.RFC3339, value.TokenExpiresAt)
	}
	return result, nil
}

func (s *Service) Client(ctx context.Context) (*Client, Settings, error) {
	settings, err := s.Settings(ctx)
	if err != nil {
		return nil, Settings{}, err
	}
	if !settings.Enabled || settings.AccessToken == "" || settings.VendorID <= 0 {
		return nil, settings, ErrDisabled
	}
	if !settings.TokenExpiresAt.IsZero() && time.Now().After(settings.TokenExpiresAt) {
		return nil, settings, errors.New("basalam access token is expired; reconnect is required")
	}
	return &Client{HTTP: s.HTTP, Token: settings.AccessToken}, settings, nil
}

func (s *Service) AuthorizationURL(ctx context.Context, userID string) (string, error) {
	settings, err := s.Settings(ctx)
	if err != nil {
		return "", err
	}
	if !settings.Enabled || settings.ClientID == "" || settings.ClientSecret == "" || settings.RedirectURI == "" {
		return "", ErrDisabled
	}
	random := make([]byte, 32)
	if _, err = rand.Read(random); err != nil {
		return "", err
	}
	state := hex.EncodeToString(random)
	digest := sha256.Sum256([]byte(state))
	if _, err = s.DB.Exec(ctx, `DELETE FROM basalam_oauth_states WHERE expires_at<=now()`); err != nil {
		return "", err
	}
	if _, err = s.DB.Exec(ctx, `INSERT INTO basalam_oauth_states(state_hash,initiated_by,expires_at) VALUES($1,$2,now()+interval '10 minutes')`, hex.EncodeToString(digest[:]), userID); err != nil {
		return "", err
	}
	query := url.Values{"client_id": {settings.ClientID}, "redirect_uri": {settings.RedirectURI}, "scope": {settings.Scopes}, "state": {state}}
	return authorizeEndpoint + "?" + query.Encode(), nil
}

func (s *Service) CompleteOAuth(ctx context.Context, state, code string) (Status, error) {
	if state == "" || code == "" {
		return Status{}, errors.New("missing oauth state or code")
	}
	digest := sha256.Sum256([]byte(state))
	var initiatedBy string
	err := s.DB.QueryRow(ctx, `DELETE FROM basalam_oauth_states WHERE state_hash=$1 AND expires_at>now() RETURNING initiated_by::text`, hex.EncodeToString(digest[:])).Scan(&initiatedBy)
	if errors.Is(err, pgx.ErrNoRows) {
		return Status{}, errors.New("oauth state is invalid or expired")
	}
	if err != nil {
		return Status{}, err
	}
	settings, err := s.Settings(ctx)
	if err != nil {
		return Status{}, err
	}
	token, err := ExchangeCode(ctx, settings.ClientID, settings.ClientSecret, settings.RedirectURI, code)
	if err != nil {
		return Status{}, err
	}
	client := &Client{HTTP: s.HTTP, Token: token.AccessToken}
	me, err := client.Me(ctx)
	if err != nil {
		return Status{}, err
	}
	if me.Vendor == nil || me.Vendor.ID <= 0 {
		return Status{}, errors.New("connected basalam account has no vendor")
	}
	webhookSecret := settings.WebhookSecret
	if webhookSecret == "" {
		value := make([]byte, 32)
		if _, err = rand.Read(value); err != nil {
			return Status{}, err
		}
		webhookSecret = hex.EncodeToString(value)
	}
	expiresAt := time.Now().Add(time.Duration(token.ExpiresIn) * time.Second).UTC()
	if token.ExpiresIn <= 0 {
		expiresAt = time.Now().Add(time.Hour).UTC()
	}
	err = s.Integrations.MergeSecret(ctx, "basalam", map[string]string{
		"access_token": token.AccessToken, "refresh_token": token.RefreshToken, "token_type": token.TokenType,
		"token_expires_at": expiresAt.Format(time.RFC3339), "vendor_id": strconv.FormatInt(me.Vendor.ID, 10),
		"vendor_title": me.Vendor.Title, "vendor_identifier": me.Vendor.Identifier, "webhook_secret": webhookSecret,
	})
	if err != nil {
		return Status{}, err
	}
	_ = initiatedBy
	return s.Status(ctx)
}

func (s *Service) Status(ctx context.Context) (Status, error) {
	settings, err := s.Settings(ctx)
	if err != nil {
		return Status{}, err
	}
	status := Status{Enabled: settings.Enabled, Connected: settings.AccessToken != "" && settings.VendorID > 0, VendorID: settings.VendorID, VendorTitle: settings.VendorTitle, VendorIdentifier: settings.VendorIdentifier, WebhookReady: settings.WebhookSecret != "", WebhookRegistered: settings.WebhookID > 0}
	if !settings.TokenExpiresAt.IsZero() {
		value := settings.TokenExpiresAt
		status.TokenExpiresAt = &value
		status.ReconnectNeeded = time.Now().After(value.Add(-5 * time.Minute))
	}
	err = s.DB.QueryRow(ctx, `SELECT count(*) FILTER(WHERE last_error IS NULL),count(*) FILTER(WHERE last_error IS NOT NULL),(SELECT count(*) FROM basalam_parcels) FROM basalam_sync_jobs`).Scan(&status.PendingJobs, &status.FailedJobs, &status.ImportedParcels)
	return status, err
}

func (s *Service) RegisterWebhook(ctx context.Context) (int64, error) {
	client, settings, err := s.Client(ctx)
	if err != nil {
		return 0, err
	}
	if !settings.WebhookEnabled || settings.WebhookURL == "" || settings.WebhookSecret == "" {
		return 0, errors.New("نشانی یا کلید Webhook باسلام آماده نیست")
	}
	if settings.WebhookID > 0 {
		return settings.WebhookID, nil
	}
	events, err := client.WebhookEvents(ctx)
	if err != nil {
		return 0, err
	}
	ids := make([]int64, 0, len(events))
	for _, event := range events {
		scope := strings.ToLower(event.Scopes)
		name := strings.ToLower(event.Name)
		if strings.Contains(scope, "vendor.product") || strings.Contains(scope, "vendor.parcel") || strings.Contains(scope, "order-processing") || strings.Contains(name, "product") || strings.Contains(name, "parcel") || strings.Contains(name, "order") {
			ids = append(ids, event.ID)
		}
	}
	if len(ids) == 0 {
		return 0, errors.New("رخداد مرتبطی برای Webhook باسلام در دسترس این Client نیست")
	}
	headers, _ := json.Marshal(map[string]string{"X-Dysonkala-Webhook-Token": settings.WebhookSecret})
	id, err := client.CreateWebhook(ctx, ids, settings.WebhookURL, string(headers))
	if err != nil {
		return 0, err
	}
	if id <= 0 {
		return 0, errors.New("باسلام شناسه Webhook ثبت‌شده را برنگرداند")
	}
	err = s.Integrations.MergeSecret(ctx, "basalam", map[string]string{"webhook_id": strconv.FormatInt(id, 10)})
	return id, err
}

func (s *Service) Categories(ctx context.Context) ([]Category, error) {
	client, _, err := s.Client(ctx)
	if err != nil {
		return nil, err
	}
	return client.Categories(ctx)
}

func boolean(value string) bool {
	parsed, _ := strconv.ParseBool(strings.TrimSpace(value))
	return parsed
}

func positiveInt64(value string, fallback int64) int64 {
	parsed, err := strconv.ParseInt(strings.TrimSpace(value), 10, 64)
	if err != nil || parsed <= 0 {
		return fallback
	}
	return parsed
}

func nonNegativeInt64(value string, fallback int64) int64 {
	parsed, err := strconv.ParseInt(strings.TrimSpace(value), 10, 64)
	if err != nil || parsed < 0 {
		return fallback
	}
	return parsed
}
