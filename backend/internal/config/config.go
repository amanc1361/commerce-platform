package config

import (
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Environment                                    string
	Address, DatabaseURL, RedisURL, AppOrigin      string
	AccessSecret, RefreshSecret, SMSProvider       string
	SettingsEncryptionKey                          string
	KavenegarAPIKey, KavenegarTemplate             string
	PaymentProvider, ZibalMerchantID, PublicAPIURL string
	MediaRoot, ImportRoot, MediaBaseURL            string
	MediaMaxBytes, ImportMaxBytes                  int64
	OTPExpiry, AccessExpiry, RefreshExpiry         time.Duration
}

func Load() (Config, error) {
	c := Config{Environment: strings.ToLower(env("APP_ENV", "development")), Address: env("HTTP_ADDRESS", ":8080"), DatabaseURL: os.Getenv("DATABASE_URL"), RedisURL: os.Getenv("REDIS_URL"), AppOrigin: env("APP_ORIGIN", "http://localhost:3000"), AccessSecret: os.Getenv("JWT_ACCESS_SECRET"), RefreshSecret: os.Getenv("JWT_REFRESH_SECRET"), SettingsEncryptionKey: os.Getenv("SETTINGS_ENCRYPTION_KEY"), SMSProvider: strings.ToLower(env("SMS_PROVIDER", "console")), KavenegarAPIKey: os.Getenv("KAVENEGAR_API_KEY"), KavenegarTemplate: env("KAVENEGAR_TEMPLATE", "dysonkala-login"), PaymentProvider: strings.ToLower(env("PAYMENT_PROVIDER", "disabled")), ZibalMerchantID: os.Getenv("ZIBAL_MERCHANT_ID"), PublicAPIURL: env("PUBLIC_API_URL", "http://localhost:8080"), MediaRoot: env("MEDIA_ROOT", "/data/media"), ImportRoot: env("IMPORT_ROOT", "/data/imports"), MediaBaseURL: env("MEDIA_BASE_URL", "http://localhost:8080/media"), MediaMaxBytes: 25 << 20, ImportMaxBytes: 50 << 20, OTPExpiry: 2 * time.Minute, AccessExpiry: 15 * time.Minute, RefreshExpiry: 30 * 24 * time.Hour}
	if c.SettingsEncryptionKey == "" {
		c.SettingsEncryptionKey = c.AccessSecret
	}
	if raw := os.Getenv("MEDIA_MAX_BYTES"); raw != "" {
		value, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || value <= 0 {
			return c, fmt.Errorf("MEDIA_MAX_BYTES must be a positive integer")
		}
		c.MediaMaxBytes = value
	}
	if raw := os.Getenv("IMPORT_MAX_BYTES"); raw != "" {
		value, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || value <= 0 {
			return c, fmt.Errorf("IMPORT_MAX_BYTES must be a positive integer")
		}
		c.ImportMaxBytes = value
	}
	if c.DatabaseURL == "" || c.RedisURL == "" {
		return c, fmt.Errorf("DATABASE_URL and REDIS_URL are required")
	}
	if c.Environment != "development" && c.Environment != "test" && c.Environment != "production" {
		return c, fmt.Errorf("APP_ENV must be development, test, or production")
	}
	if len(c.AccessSecret) < 32 || len(c.RefreshSecret) < 32 {
		return c, fmt.Errorf("JWT secrets must be at least 32 bytes")
	}
	if c.AccessSecret == c.RefreshSecret {
		return c, fmt.Errorf("JWT access and refresh secrets must be different")
	}
	if c.SMSProvider != "console" && c.SMSProvider != "kavenegar" && c.SMSProvider != "smsir" {
		return c, fmt.Errorf("SMS_PROVIDER must be console, kavenegar, or smsir")
	}
	if c.PaymentProvider != "disabled" && c.PaymentProvider != "mock" && c.PaymentProvider != "zibal" {
		return c, fmt.Errorf("PAYMENT_PROVIDER must be disabled, mock, or zibal")
	}
	if c.SMSProvider == "kavenegar" && c.KavenegarAPIKey == "" {
		return c, fmt.Errorf("KAVENEGAR_API_KEY is required for kavenegar")
	}
	if c.PaymentProvider == "zibal" && c.ZibalMerchantID == "" {
		return c, fmt.Errorf("ZIBAL_MERCHANT_ID is required for zibal")
	}
	if c.Environment == "production" {
		if os.Getenv("SETTINGS_ENCRYPTION_KEY") == "" || len(c.SettingsEncryptionKey) < 32 {
			return c, fmt.Errorf("SETTINGS_ENCRYPTION_KEY must be at least 32 bytes in production")
		}
		for key, value := range map[string]string{"APP_ORIGIN": c.AppOrigin, "PUBLIC_API_URL": c.PublicAPIURL, "MEDIA_BASE_URL": c.MediaBaseURL} {
			parsed, err := url.Parse(value)
			if err != nil || parsed.Scheme != "https" || parsed.Host == "" || parsed.User != nil {
				return c, fmt.Errorf("%s must be an absolute HTTPS URL in production", key)
			}
		}
		for key, value := range map[string]string{"JWT_ACCESS_SECRET": c.AccessSecret, "JWT_REFRESH_SECRET": c.RefreshSecret} {
			lower := strings.ToLower(value)
			if strings.Contains(lower, "change-me") || strings.Contains(lower, "replace-me") || strings.Contains(lower, "development") || strings.Contains(lower, "placeholder") {
				return c, fmt.Errorf("%s contains a known placeholder", key)
			}
		}
	}
	return c, nil
}

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
