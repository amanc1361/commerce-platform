package integrations

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"

	"commerce-platform/backend/internal/auth"
	"commerce-platform/backend/internal/payment"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Defaults struct {
	SMSProvider, KavenegarAPIKey, KavenegarTemplate string
	PaymentProvider, ZibalMerchant, PublicAPIURL    string
}
type Service struct {
	DB       *pgxpool.Pool
	key      [32]byte
	defaults Defaults
}
type View struct {
	Kind             string            `json:"kind"`
	Provider         string            `json:"provider"`
	Enabled          bool              `json:"enabled"`
	Config           map[string]string `json:"config"`
	SecretConfigured bool              `json:"secret_configured"`
}
type Update struct {
	Provider string            `json:"provider"`
	Enabled  bool              `json:"enabled"`
	Config   map[string]string `json:"config"`
	Secret   string            `json:"secret"`
}

func New(db *pgxpool.Pool, encryptionKey string, defaults Defaults) *Service {
	return &Service{DB: db, key: sha256.Sum256([]byte(encryptionKey)), defaults: defaults}
}

func (s *Service) Get(ctx context.Context, kind string) (View, error) {
	var view View
	var raw []byte
	err := s.DB.QueryRow(ctx, `SELECT kind,provider,is_enabled,public_config,secret_config FROM integration_settings WHERE kind=$1`, kind).Scan(&view.Kind, &view.Provider, &view.Enabled, &view.Config, &raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return s.defaultView(kind), nil
	}
	view.SecretConfigured = len(raw) > 0
	if !view.SecretConfigured {
		secret, secretErr := s.secret(ctx, kind)
		view.SecretConfigured = secretErr == nil && secret != ""
	}
	return view, err
}
func (s *Service) Save(ctx context.Context, kind, userID string, input Update) (View, error) {
	input.Provider = strings.ToLower(strings.TrimSpace(input.Provider))
	if input.Config == nil {
		input.Config = map[string]string{}
	}
	if err := validate(kind, input); err != nil {
		return View{}, err
	}
	if kind == "payment" {
		return s.savePayment(ctx, userID, input)
	}
	current, err := s.Get(ctx, kind)
	if err != nil {
		return View{}, err
	}
	if (kind == "torob" || kind == "basalam") && input.Enabled {
		secrets := map[string]string{}
		if currentSecret, secretErr := s.secret(ctx, kind); secretErr == nil && currentSecret != "" {
			_ = json.Unmarshal([]byte(currentSecret), &secrets)
		}
		if input.Secret != "" {
			incoming := map[string]string{}
			if json.Unmarshal([]byte(input.Secret), &incoming) != nil {
				return View{}, errors.New("کلیدهای محرمانه اتصال معتبر نیستند")
			}
			for key, value := range incoming {
				if strings.TrimSpace(value) != "" {
					secrets[key] = strings.TrimSpace(value)
				}
			}
		}
		if kind == "torob" && input.Config["webhook_enabled"] == "true" && strings.TrimSpace(secrets["webhook_token"]) == "" {
			return View{}, errors.New("توکن Webhook ترب برای فعال‌سازی ارسال سریع محصولات الزامی است")
		}
		if kind == "torob" && input.Config["shop_api_enabled"] == "true" && strings.TrimSpace(secrets["shop_api_token"]) == "" {
			return View{}, errors.New("توکن Shop API ترب برای اتصال پنل الزامی است")
		}
		if kind == "basalam" && strings.TrimSpace(secrets["client_secret"]) == "" {
			return View{}, errors.New("Client Secret باسلام برای فعال‌سازی الزامی است")
		}
	}
	requiresSecret := kind != "torob" || input.Config["webhook_enabled"] == "true" || input.Config["shop_api_enabled"] == "true"
	if input.Enabled && requiresSecret && input.Secret == "" && (!current.SecretConfigured || current.Provider != input.Provider) {
		return View{}, errors.New("برای فعال‌سازی یا تغییر سرویس، کلید جدید را وارد کنید")
	}
	var encrypted []byte
	if input.Secret != "" {
		if kind == "torob" || kind == "basalam" {
			currentSecret, _ := s.secret(ctx, kind)
			var currentValues, newValues map[string]string
			_ = json.Unmarshal([]byte(currentSecret), &currentValues)
			if currentValues == nil {
				currentValues = map[string]string{}
			}
			if err := json.Unmarshal([]byte(input.Secret), &newValues); err != nil {
				return View{}, errors.New("کلیدهای محرمانه اتصال معتبر نیستند")
			}
			for key, value := range newValues {
				if strings.TrimSpace(value) != "" {
					currentValues[key] = strings.TrimSpace(value)
				}
			}
			merged, err := json.Marshal(currentValues)
			if err != nil {
				return View{}, err
			}
			input.Secret = string(merged)
		}
		var err error
		encrypted, err = s.encrypt([]byte(input.Secret))
		if err != nil {
			return View{}, err
		}
	} else {
		_ = s.DB.QueryRow(ctx, `SELECT secret_config FROM integration_settings WHERE kind=$1`, kind).Scan(&encrypted)
	}
	_, err = s.DB.Exec(ctx, `INSERT INTO integration_settings(kind,provider,is_enabled,public_config,secret_config,updated_by,updated_at) VALUES($1,$2,$3,$4,$5,$6,now()) ON CONFLICT(kind) DO UPDATE SET provider=excluded.provider,is_enabled=excluded.is_enabled,public_config=excluded.public_config,secret_config=COALESCE(excluded.secret_config,integration_settings.secret_config),updated_by=excluded.updated_by,updated_at=now()`, kind, input.Provider, input.Enabled, input.Config, encrypted, userID)
	if err != nil {
		return View{}, err
	}
	if kind == "payment" && input.Enabled {
		command, providerErr := s.DB.Exec(ctx, `UPDATE payment_providers SET is_active=true WHERE code=$1`, input.Provider)
		if providerErr != nil {
			return View{}, providerErr
		}
		if command.RowsAffected() != 1 {
			return View{}, errors.New("درگاه انتخاب‌شده در سامانه ثبت نشده است")
		}
	}
	return s.Get(ctx, kind)
}
func validate(kind string, input Update) error {
	switch kind {
	case "sms":
		if input.Provider != "kavenegar" && input.Provider != "smsir" && input.Provider != "console" {
			return errors.New("سامانه پیامک انتخاب‌شده پشتیبانی نمی‌شود")
		}
		if input.Enabled && input.Provider == "kavenegar" && strings.TrimSpace(input.Config["template"]) == "" {
			return errors.New("نام الگوی کاوه‌نگار الزامی است")
		}
		if template := input.Config["stock_template_smsir"]; input.Provider == "smsir" && template != "" {
			id, err := strconv.ParseInt(template, 10, 64)
			if err != nil || id <= 0 {
				return errors.New("شناسه قالب اطلاع از موجودی معتبر نیست")
			}
		}
		if input.Enabled && input.Provider == "smsir" {
			if _, err := strconv.ParseInt(input.Config["template_id"], 10, 64); err != nil {
				return errors.New("شناسه عددی قالب SMS.ir الزامی است")
			}
		}
	case "payment":
		if input.Enabled && input.Provider == "disabled" {
			return errors.New("برای فعال‌سازی درگاه، ارائه‌دهنده پرداخت را انتخاب کنید")
		}
		if input.Provider != "zibal" && input.Provider != "disabled" && input.Provider != "mock" {
			return errors.New("درگاه پرداخت انتخاب‌شده پشتیبانی نمی‌شود")
		}
	case "torob":
		if input.Provider != "torob" {
			return errors.New("ارائه‌دهنده اتصال ترب معتبر نیست")
		}
		storeURL := strings.TrimRight(strings.TrimSpace(input.Config["store_url"]), "/")
		if input.Enabled && (storeURL == "" || (!strings.HasPrefix(storeURL, "https://") && !strings.HasPrefix(storeURL, "http://"))) {
			return errors.New("نشانی کامل فروشگاه برای اتصال ترب الزامی است")
		}
		if input.Secret != "" {
			var secrets map[string]string
			if json.Unmarshal([]byte(input.Secret), &secrets) != nil {
				return errors.New("کلیدهای اتصال ترب معتبر نیستند")
			}
		}
	case "basalam":
		if input.Provider != "basalam" {
			return errors.New("ارائه‌دهنده اتصال باسلام معتبر نیست")
		}
		if input.Enabled && strings.TrimSpace(input.Config["client_id"]) == "" {
			return errors.New("Client ID باسلام الزامی است")
		}
		redirectURI := strings.TrimSpace(input.Config["redirect_uri"])
		if input.Enabled && (!strings.HasPrefix(redirectURI, "https://") && !strings.HasPrefix(redirectURI, "http://localhost")) {
			return errors.New("نشانی Callback باسلام باید HTTPS باشد")
		}
		webhookURL := strings.TrimSpace(input.Config["webhook_url"])
		if input.Enabled && input.Config["webhook_enabled"] == "true" && !strings.HasPrefix(webhookURL, "https://") {
			return errors.New("نشانی Webhook باسلام باید HTTPS باشد")
		}
		mediaOrigin := strings.TrimRight(strings.TrimSpace(input.Config["media_origin"]), "/")
		if input.Enabled && (mediaOrigin == "" || (!strings.HasPrefix(mediaOrigin, "https://") && !strings.HasPrefix(mediaOrigin, "http://localhost"))) {
			return errors.New("مبدأ عمومی تصاویر باسلام باید HTTPS باشد")
		}
		for key, title := range map[string]string{"price_divisor": "تقسیم‌کننده قیمت", "package_weight_grams": "وزن بسته"} {
			value, err := strconv.ParseInt(strings.TrimSpace(input.Config[key]), 10, 64)
			if err != nil || value <= 0 {
				return fmt.Errorf("%s باسلام باید عددی بزرگ‌تر از صفر باشد", title)
			}
		}
		preparation, err := strconv.ParseInt(strings.TrimSpace(input.Config["preparation_days"]), 10, 64)
		if err != nil || preparation < 0 || preparation > 90 {
			return errors.New("زمان آماده‌سازی باسلام باید بین صفر تا ۹۰ روز باشد")
		}
		if input.Secret != "" {
			var secrets map[string]string
			if json.Unmarshal([]byte(input.Secret), &secrets) != nil {
				return errors.New("کلیدهای اتصال باسلام معتبر نیستند")
			}
		}
	default:
		return errors.New("نوع تنظیمات معتبر نیست")
	}
	return nil
}
func (s *Service) defaultView(kind string) View {
	if kind == "torob" {
		return View{Kind: kind, Provider: "torob", Enabled: false, Config: map[string]string{"product_api_enabled": "false", "webhook_enabled": "false", "shop_api_enabled": "false", "order_tracking_enabled": "false"}}
	}
	if kind == "basalam" {
		return View{Kind: kind, Provider: "basalam", Enabled: false, Config: map[string]string{
			"product_sync_enabled": "true", "order_sync_enabled": "true", "webhook_enabled": "true",
			"price_divisor": "1", "preparation_days": "2", "package_weight_grams": "500",
		}}
	}
	if kind == "sms" {
		return View{Kind: kind, Provider: s.defaults.SMSProvider, Enabled: true, Config: map[string]string{"template": s.defaults.KavenegarTemplate}, SecretConfigured: s.defaults.KavenegarAPIKey != ""}
	}
	return View{Kind: kind, Provider: s.defaults.PaymentProvider, Enabled: s.defaults.PaymentProvider != "disabled", Config: map[string]string{}, SecretConfigured: s.defaults.ZibalMerchant != ""}
}
func (s *Service) secret(ctx context.Context, kind string) (string, error) {
	var raw []byte
	err := s.DB.QueryRow(ctx, `SELECT secret_config FROM integration_settings WHERE kind=$1`, kind).Scan(&raw)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	if errors.Is(err, pgx.ErrNoRows) || len(raw) == 0 {
		if kind == "sms" {
			return s.defaults.KavenegarAPIKey, nil
		}
		if kind == "payment" {
			return s.defaults.ZibalMerchant, nil
		}
		return "", nil
	}
	if err != nil {
		return "", err
	}
	plain, err := s.decrypt(raw)
	return string(plain), err
}

// Secret returns the decrypted server-side credential for an integration.
// It must never be exposed by an HTTP response.
func (s *Service) Secret(ctx context.Context, kind string) (string, error) {
	return s.secret(ctx, kind)
}

// MergeSecret updates selected encrypted credential fields without exposing or
// replacing the remaining values. It is used by server-side OAuth callbacks.
func (s *Service) MergeSecret(ctx context.Context, kind string, values map[string]string) error {
	current := map[string]string{}
	raw, err := s.secret(ctx, kind)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if raw != "" && json.Unmarshal([]byte(raw), &current) != nil {
		return errors.New("stored integration credentials are invalid")
	}
	for key, value := range values {
		if strings.TrimSpace(value) != "" {
			current[key] = strings.TrimSpace(value)
		}
	}
	encoded, err := json.Marshal(current)
	if err != nil {
		return err
	}
	encrypted, err := s.encrypt(encoded)
	if err != nil {
		return err
	}
	command, err := s.DB.Exec(ctx, `UPDATE integration_settings SET secret_config=$2,updated_at=now() WHERE kind=$1`, kind, encrypted)
	if err != nil {
		return err
	}
	if command.RowsAffected() != 1 {
		return errors.New("integration settings do not exist")
	}
	return nil
}
func (s *Service) encrypt(plain []byte) ([]byte, error) {
	block, err := aes.NewCipher(s.key[:])
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err = io.ReadFull(rand.Reader, nonce); err != nil {
		return nil, err
	}
	return gcm.Seal(nonce, nonce, plain, nil), nil
}
func (s *Service) decrypt(value []byte) ([]byte, error) {
	block, err := aes.NewCipher(s.key[:])
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(value) < gcm.NonceSize() {
		return nil, errors.New("invalid encrypted settings")
	}
	return gcm.Open(nil, value[:gcm.NonceSize()], value[gcm.NonceSize():], nil)
}

func (s *Service) SMSMetadata(ctx context.Context) (string, string) {
	v, err := s.Get(ctx, "sms")
	if err != nil || !v.Enabled {
		return "disabled", ""
	}
	template := v.Config["template"]
	if v.Provider == "smsir" {
		template = v.Config["template_id"]
	}
	return v.Provider, template
}
func (s *Service) SendOTP(ctx context.Context, phone, code string) error {
	v, err := s.Get(ctx, "sms")
	if err != nil {
		return err
	}
	if !v.Enabled {
		return errors.New("sms service is disabled")
	}
	if v.Provider == "console" {
		return auth.ConsoleSender{}.SendOTP(ctx, phone, code)
	}
	secret, err := s.secret(ctx, "sms")
	if err != nil || secret == "" {
		return errors.New("sms credentials are not configured")
	}
	switch v.Provider {
	case "kavenegar":
		return auth.KavenegarSender{APIKey: secret, Template: v.Config["template"]}.SendOTP(ctx, phone, code)
	case "smsir":
		id, err := strconv.ParseInt(v.Config["template_id"], 10, 64)
		if err != nil {
			return err
		}
		return auth.SMSIRSender{APIKey: secret, TemplateID: id, Parameter: v.Config["parameter"]}.SendOTP(ctx, phone, code)
	}
	return errors.New("unsupported sms provider")
}
func (s *Service) PaymentProviderName(ctx context.Context) string {
	v, err := s.Get(ctx, "payment")
	if err != nil || !v.Enabled {
		return "disabled"
	}
	return v.Provider
}

// ResolvePaymentProvider snapshots configuration before an order transaction locks rows.
func (s *Service) ResolvePaymentProvider(ctx context.Context) (payment.Provider, string, error) {
	v, err := s.Get(ctx, "payment")
	if err != nil {
		return nil, "", err
	}
	if !v.Enabled || v.Provider == "disabled" {
		return nil, "", payment.ErrUnavailable
	}
	if v.Provider == "mock" {
		return payment.Mock{BaseURL: s.defaults.PublicAPIURL}, "mock", nil
	}
	secret, err := s.secret(ctx, "payment")
	if err != nil || secret == "" {
		return nil, "", payment.ErrUnavailable
	}
	if v.Provider == "zibal" {
		snapshot, err := s.encrypt([]byte(secret))
		if err != nil {
			return nil, "", err
		}
		return boundPayment{Provider: payment.Zibal{Merchant: secret}, snapshot: snapshot}, "zibal", nil
	}
	return nil, "", fmt.Errorf("unsupported runtime payment provider %s", v.Provider)
}
func (s *Service) Create(ctx context.Context, in payment.Request) (payment.Result, error) {
	provider, _, err := s.ResolvePaymentProvider(ctx)
	if err != nil {
		return payment.Result{}, err
	}
	return provider.Create(ctx, in)
}
func (s *Service) Verify(ctx context.Context, authority string, amount int64) error {
	v, err := s.Get(ctx, "payment")
	if err != nil {
		return err
	}
	if v.Provider == "mock" {
		return payment.Mock{}.Verify(ctx, authority, amount)
	}
	secret, err := s.secret(ctx, "payment")
	if err != nil {
		return err
	}
	if v.Provider == "zibal" {
		return payment.Zibal{Merchant: secret}.Verify(ctx, authority, amount)
	}
	return errors.New("unsupported runtime payment provider")
}
func (s *Service) VerifyForProvider(ctx context.Context, provider, authority string, amount int64) error {
	if provider == "mock" {
		return payment.Mock{}.Verify(ctx, authority, amount)
	}
	if provider != "zibal" {
		return errors.New("unsupported payment provider")
	}
	secret, err := s.secret(ctx, "payment")
	if err != nil || secret == "" {
		return errors.New("payment credentials are not configured")
	}
	return payment.Zibal{Merchant: secret}.Verify(ctx, authority, amount)
}
