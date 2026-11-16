package integrations

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"

	"github.com/dysonkala/platform/backend/internal/auth"
	"github.com/dysonkala/platform/backend/internal/payment"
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
	current, err := s.Get(ctx, kind)
	if err != nil {
		return View{}, err
	}
	if input.Enabled && input.Secret == "" && (!current.SecretConfigured || current.Provider != input.Provider) {
		return View{}, errors.New("برای فعال‌سازی یا تغییر سرویس، کلید جدید را وارد کنید")
	}
	var encrypted []byte
	if input.Secret != "" {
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
		if input.Enabled && input.Provider == "smsir" {
			if _, err := strconv.ParseInt(input.Config["template_id"], 10, 64); err != nil {
				return errors.New("شناسه عددی قالب SMS.ir الزامی است")
			}
		}
	case "payment":
		if input.Provider != "zibal" && input.Provider != "disabled" && input.Provider != "mock" {
			return errors.New("درگاه پرداخت انتخاب‌شده پشتیبانی نمی‌شود")
		}
	default:
		return errors.New("نوع تنظیمات معتبر نیست")
	}
	return nil
}
func (s *Service) defaultView(kind string) View {
	if kind == "sms" {
		return View{Kind: kind, Provider: s.defaults.SMSProvider, Enabled: s.defaults.SMSProvider != "console", Config: map[string]string{"template": s.defaults.KavenegarTemplate}, SecretConfigured: s.defaults.KavenegarAPIKey != ""}
	}
	return View{Kind: kind, Provider: s.defaults.PaymentProvider, Enabled: s.defaults.PaymentProvider != "disabled", Config: map[string]string{}, SecretConfigured: s.defaults.ZibalMerchant != ""}
}
func (s *Service) secret(ctx context.Context, kind string) (string, error) {
	var raw []byte
	err := s.DB.QueryRow(ctx, `SELECT secret_config FROM integration_settings WHERE kind=$1`, kind).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) || len(raw) == 0 {
		if kind == "sms" {
			return s.defaults.KavenegarAPIKey, nil
		}
		return s.defaults.ZibalMerchant, nil
	}
	if err != nil {
		return "", err
	}
	plain, err := s.decrypt(raw)
	return string(plain), err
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
	case "console":
		return auth.ConsoleSender{}.SendOTP(ctx, phone, code)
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
func (s *Service) Create(ctx context.Context, in payment.Request) (payment.Result, error) {
	v, err := s.Get(ctx, "payment")
	if err != nil {
		return payment.Result{}, err
	}
	if !v.Enabled {
		return payment.Result{}, errors.New("payment service is disabled")
	}
	if v.Provider == "mock" {
		return payment.Mock{BaseURL: s.defaults.PublicAPIURL}.Create(ctx, in)
	}
	secret, err := s.secret(ctx, "payment")
	if err != nil || secret == "" {
		return payment.Result{}, errors.New("payment credentials are not configured")
	}
	if v.Provider == "zibal" {
		return payment.Zibal{Merchant: secret}.Create(ctx, in)
	}
	return payment.Result{}, fmt.Errorf("unsupported runtime payment provider %s", v.Provider)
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
