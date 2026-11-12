package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/dysonkala/platform/backend/internal/auth"
	"github.com/dysonkala/platform/backend/internal/catalog"
	"github.com/dysonkala/platform/backend/internal/commerce"
	"github.com/dysonkala/platform/backend/internal/config"
	"github.com/dysonkala/platform/backend/internal/httpapi"
	"github.com/dysonkala/platform/backend/internal/payment"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

func main() {
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		resp, err := http.Get("http://127.0.0.1:8080/healthz")
		if err != nil || resp.StatusCode != 200 {
			os.Exit(1)
		}
		return
	}
	cfg, err := config.Load()
	if err != nil {
		slog.Error("invalid configuration", "error", err)
		os.Exit(1)
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		slog.Error("database connection failed")
		os.Exit(1)
	}
	defer db.Close()
	opt, err := redis.ParseURL(cfg.RedisURL)
	if err != nil {
		slog.Error("invalid redis URL")
		os.Exit(1)
	}
	redisClient := redis.NewClient(opt)
	defer redisClient.Close()
	var sender auth.Sender = auth.ConsoleSender{}
	if cfg.SMSProvider == "kavenegar" {
		sender = auth.KavenegarSender{APIKey: cfg.KavenegarAPIKey, Template: cfg.KavenegarTemplate}
	}
	otp := auth.NewOTPService(redisClient, sender, cfg.OTPExpiry, cfg.AccessSecret)
	var paymentProvider payment.Provider = payment.Disabled{}
	if cfg.PaymentProvider == "mock" {
		paymentProvider = payment.Mock{BaseURL: cfg.PublicAPIURL}
	} else if cfg.PaymentProvider == "zibal" {
		paymentProvider = payment.Zibal{Merchant: cfg.ZibalMerchantID}
	}
	commerceService := &commerce.Service{DB: db, Payment: paymentProvider, PaymentName: cfg.PaymentProvider, PublicAPIURL: cfg.PublicAPIURL}
	development := strings.HasPrefix(cfg.AppOrigin, "http://localhost")
	server := httpapi.New(db, catalog.NewRepository(db), otp, auth.NewTokenService(cfg.AccessSecret, cfg.RefreshSecret, cfg.AccessExpiry, cfg.RefreshExpiry), commerceService, development, cfg.SMSProvider == "console" && development, cfg.PaymentProvider == "mock" && development)
	httpServer := &http.Server{Addr: cfg.Address, Handler: server.Router(cfg.AppOrigin), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second}
	go func() {
		slog.Info("api listening", "address", cfg.Address)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			slog.Error("server failed", "error", err)
			os.Exit(1)
		}
	}()
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpServer.Shutdown(shutdown)
}
