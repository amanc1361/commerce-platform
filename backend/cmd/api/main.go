package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"commerce-platform/backend/internal/auth"
	basalamintegration "commerce-platform/backend/internal/basalam"
	"commerce-platform/backend/internal/catalog"
	"commerce-platform/backend/internal/commerce"
	"commerce-platform/backend/internal/config"
	"commerce-platform/backend/internal/httpapi"
	"commerce-platform/backend/internal/importer"
	"commerce-platform/backend/internal/integrations"
	"commerce-platform/backend/internal/jobs"
	"commerce-platform/backend/internal/payment"
	"commerce-platform/backend/internal/promotions"
	mediastore "commerce-platform/backend/internal/storage"
	torobintegration "commerce-platform/backend/internal/torob"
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
	torobService, err := torobintegration.New(db, integrationService)
	if err != nil {
		slog.Error("torob integration initialization failed", "error", err)
		os.Exit(1)
	}
	basalamService := basalamintegration.New(db, integrationService)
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
		if _, err := db.Exec(ctx, `SELECT refresh_catalog_listing($1)`, *event.AggregateID); err != nil {
			return err
		}
		if err := torobService.QueueProduct(ctx, *event.AggregateID); err != nil {
			return err
		}
		return basalamService.QueueProduct(ctx, *event.AggregateID)
	})
	outbox.Handle("payment.verify", func(ctx context.Context, event jobs.Event) error {
		if event.AggregateID == nil {
			return errors.New("missing payment ID")
		}
		_, err := commerceService.VerifyPendingPayment(ctx, *event.AggregateID)
		return err
	})
	if os.Getenv("COMMERCE_RESTORE_READ_ONLY") != "1" {
		go outbox.Run(workerContext)
		go importService.RunWorker(workerContext)
		go func() {
			ticker := time.NewTicker(torobintegration.WebhookInterval)
			defer ticker.Stop()
			for {
				if _, err := torobService.DispatchWebhook(workerContext); err != nil && workerContext.Err() == nil {
					slog.Error("torob webhook dispatch failed", "error", err)
				}
				select {
				case <-workerContext.Done():
					return
				case <-ticker.C:
				}
			}
		}()
		go func() {
			ticker := time.NewTicker(2 * time.Second)
			defer ticker.Stop()
			for {
				for {
					processed, processErr := basalamService.DispatchOne(workerContext)
					if processErr != nil && workerContext.Err() == nil {
						slog.Error("basalam catalog sync failed", "error", processErr)
					}
					if !processed || processErr != nil {
						break
					}
				}
				select {
				case <-workerContext.Done():
					return
				case <-ticker.C:
				}
			}
		}()
		go func() {
			ticker := time.NewTicker(5 * time.Minute)
			defer ticker.Stop()
			for {
				if _, syncErr := basalamService.SyncParcels(workerContext); syncErr != nil && !errors.Is(syncErr, basalamintegration.ErrDisabled) && workerContext.Err() == nil {
					slog.Error("basalam order sync failed", "error", syncErr)
				}
				select {
				case <-workerContext.Done():
					return
				case <-ticker.C:
				}
			}
		}()
		go func() {
			ticker := time.NewTicker(3 * time.Second)
			defer ticker.Stop()
			for {
				processed, processErr := basalamService.ProcessWebhookOne(workerContext)
				if processErr != nil && workerContext.Err() == nil {
					slog.Error("basalam webhook processing failed", "error", processErr)
				}
				if processed && processErr == nil {
					continue
				}
				select {
				case <-workerContext.Done():
					return
				case <-ticker.C:
				}
			}
		}()
		go func() {
			timer := time.NewTicker(time.Minute)
			defer timer.Stop()
			for {
				select {
				case <-workerContext.Done():
					return
				case <-timer.C:
					if err := integrationService.NotifyAvailableStock(workerContext); err != nil && workerContext.Err() == nil {
						slog.Error("stock notification failed", "error", err)
					}
				}
			}
		}()
		go func() {
			ticker := time.NewTicker(time.Minute)
			defer ticker.Stop()
			for {
				if _, err := db.Exec(workerContext, `SELECT retire_expired_stock()`); err != nil && workerContext.Err() == nil {
					slog.Error("expired lot cleanup failed", "error", err)
				}
				if _, err := db.Exec(workerContext, `DELETE FROM purchase_download_sessions WHERE expires_at<now()-interval '1 day' AND (busy_until IS NULL OR busy_until<now())`); err != nil && workerContext.Err() == nil {
					slog.Error("download session cleanup failed", "error", err)
				}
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
	}
	development := cfg.Environment == "development"
	server := httpapi.New(db, redisClient, catalog.NewRepository(db), otp, auth.NewTokenService(cfg.AccessSecret, cfg.RefreshSecret, cfg.AccessExpiry, cfg.RefreshExpiry), commerceService, media, importService, integrationService, torobService, basalamService, development, cfg.SMSProvider == "console" && development, cfg.PaymentProvider == "mock" && development)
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
