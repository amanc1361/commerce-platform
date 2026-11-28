package config

import (
	"strings"
	"testing"
)

func setValidEnvironment(t *testing.T) {
	t.Helper()
	t.Setenv("APP_ENV", "development")
	t.Setenv("DATABASE_URL", "postgres://app:secret@db:5432/store")
	t.Setenv("REDIS_URL", "redis://redis:6379/0")
	t.Setenv("JWT_ACCESS_SECRET", strings.Repeat("a", 32))
	t.Setenv("JWT_REFRESH_SECRET", strings.Repeat("b", 32))
	t.Setenv("SETTINGS_ENCRYPTION_KEY", strings.Repeat("c", 32))
	t.Setenv("APP_ORIGIN", "https://shop.example.test")
	t.Setenv("PUBLIC_API_URL", "https://shop.example.test")
	t.Setenv("MEDIA_BASE_URL", "https://shop.example.test/media")
	t.Setenv("SMS_PROVIDER", "console")
	t.Setenv("PAYMENT_PROVIDER", "disabled")
}

func TestLoadDevelopment(t *testing.T) {
	setValidEnvironment(t)
	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if cfg.Environment != "development" {
		t.Fatalf("Environment = %q", cfg.Environment)
	}
}

func TestLoadRejectsSharedJWTSecret(t *testing.T) {
	setValidEnvironment(t)
	t.Setenv("JWT_REFRESH_SECRET", strings.Repeat("a", 32))
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "must be different") {
		t.Fatalf("Load() error = %v", err)
	}
}

func TestLoadRejectsUnsafeProductionConfiguration(t *testing.T) {
	setValidEnvironment(t)
	t.Setenv("APP_ENV", "production")
	t.Setenv("APP_ORIGIN", "http://shop.example.test")
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "APP_ORIGIN") {
		t.Fatalf("Load() error = %v", err)
	}
}

func TestLoadAcceptsProductionConfiguration(t *testing.T) {
	setValidEnvironment(t)
	t.Setenv("APP_ENV", "production")
	t.Setenv("APP_ORIGIN", "https://shop.example.test")
	t.Setenv("PUBLIC_API_URL", "https://api.example.test")
	t.Setenv("MEDIA_BASE_URL", "https://api.example.test/media")
	t.Setenv("SMS_PROVIDER", "kavenegar")
	t.Setenv("KAVENEGAR_API_KEY", "secret-key")
	t.Setenv("PAYMENT_PROVIDER", "zibal")
	t.Setenv("ZIBAL_MERCHANT_ID", "merchant")
	if _, err := Load(); err != nil {
		t.Fatalf("Load() error = %v", err)
	}
}
