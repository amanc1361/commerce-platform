package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dysonkala/platform/backend/internal/auth"
	"github.com/dysonkala/platform/backend/internal/catalog"
	"github.com/dysonkala/platform/backend/internal/commerce"
	"github.com/dysonkala/platform/backend/internal/config"
	"github.com/dysonkala/platform/backend/internal/httpapi"
	"github.com/dysonkala/platform/backend/internal/importer"
	"github.com/dysonkala/platform/backend/internal/integrations"
	"github.com/dysonkala/platform/backend/internal/jobs"
	"github.com/dysonkala/platform/backend/internal/payment"
	"github.com/dysonkala/platform/backend/internal/promotions"
	mediastore "github.com/dysonkala/platform/backend/internal/storage"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

func main() {
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		client := http.Client{Timeout: 2 * time.Second}
		resp, err := client.Get("http://127.0.0.1:8080/readyz")
		if err != nil || resp.StatusCode != 200 {
			os.Exit(1)
		}
		_ = resp.Body.Close()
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
	integrationService := integrations.New(db, cfg.SettingsEncryptionKey, integrations.Defaults{SMSProvider: cfg.SMSProvider, KavenegarAPIKey: cfg.KavenegarAPIKey, KavenegarTemplate: cfg.KavenegarTemplate, PaymentProvider: cfg.PaymentProvider, ZibalMerchant: cfg.ZibalMerchantID, PublicAPIURL: cfg.PublicAPIURL})
	otp := auth.NewOTPService(db, redisClient, integrationService, cfg.SMSProvider, cfg.KavenegarTemplate, cfg.OTPExpiry, cfg.AccessSecret)
	var paymentProvider payment.Provider = integrationService
	promotionService := promotions.New(db)
	commerceService := &commerce.Service{DB: db, Payment: paymentProvider, PaymentName: cfg.PaymentProvider, PublicAPIURL: cfg.PublicAPIURL, AppOrigin: cfg.AppOrigin, Promotions: promotionService}
	media, err := mediastore.NewLocal(cfg.MediaRoot, cfg.MediaBaseURL, cfg.MediaMaxBytes)
	if err != nil {
		slog.Error("media storage initialization failed", "error", err)
		os.Exit(1)
	}
	staging, err := importer.NewStaging(cfg.ImportRoot, cfg.ImportMaxBytes)
	if err != nil {
		slog.Error("import staging initialization failed", "error", err)
		os.Exit(1)
	}
	importService := importer.NewService(db, staging, media)
	workerContext, stopWorkers := context.WithCancel(context.Background())
	defer stopWorkers()
	outbox := jobs.NewOutbox(db, time.Second)
	outbox.Handle("catalog.product.changed", func(ctx context.Context, event jobs.Event) error {
		if event.AggregateID == nil {
			return nil
		}
		_, err := db.Exec(ctx, `SELECT refresh_catalog_listing($1)`, *event.AggregateID)
		return err
	})
	go outbox.Run(workerContext)
	go func() {
		ticker := time.NewTicker(time.Minute)
		defer ticker.Stop()
		for {
			if _, err := commerceService.ReleaseExpiredReservations(workerContext); err != nil && workerContext.Err() == nil {
				slog.Error("reservation cleanup failed", "error", err)
			}
			select {
			case <-workerContext.Done():
				return
			case <-ticker.C:
			}
		}
	}()
	development := cfg.Environment == "development"
	server := httpapi.New(db, redisClient, catalog.NewRepository(db), otp, auth.NewTokenService(cfg.AccessSecret, cfg.RefreshSecret, cfg.AccessExpiry, cfg.RefreshExpiry), commerceService, media, importService, integrationService, development, cfg.SMSProvider == "console" && development, cfg.PaymentProvider == "mock" && development)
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
	stopWorkers()
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpServer.Shutdown(shutdown)
}
