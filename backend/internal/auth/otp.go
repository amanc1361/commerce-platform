package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

var ErrRateLimited = errors.New("rate limited")
var ErrInvalidOTP = errors.New("invalid or expired otp")

const maxOTPAttempts = 5

type Sender interface {
	SendOTP(context.Context, string, string) error
}
type senderMetadata interface {
	SMSMetadata(context.Context) (string, string)
}

type ConsoleSender struct{}

func (ConsoleSender) SendOTP(_ context.Context, phone, _ string) error {
	slog.Info("development otp requested", "phone_suffix", phone[len(phone)-4:])
	return nil
}

// OTPService keeps challenges and delivery history in PostgreSQL. Redis is
// deliberately limited to short-lived throttling and is not a source of truth.
type OTPService struct {
	db       *pgxpool.Pool
	redis    *redis.Client
	sender   Sender
	provider string
	template string
	expiry   time.Duration
	pepper   string
}

func NewOTPService(db *pgxpool.Pool, client *redis.Client, sender Sender, provider, template string, expiry time.Duration, pepper string) *OTPService {
	return &OTPService{db: db, redis: client, sender: sender, provider: provider, template: template, expiry: expiry, pepper: pepper}
}

func (s *OTPService) Request(ctx context.Context, phone string) (string, error) {
	provider, template := s.provider, s.template
	if dynamic, ok := s.sender.(senderMetadata); ok {
		provider, template = dynamic.SMSMetadata(ctx)
	}
	cooldown := "otp:cooldown:" + phone
	ok, err := s.redis.SetNX(ctx, cooldown, "1", time.Minute).Result()
	if err != nil {
		return "", fmt.Errorf("set otp cooldown: %w", err)
	}
	if !ok {
		return "", ErrRateLimited
	}
	releaseCooldown := true
	defer func() {
		if releaseCooldown {
			_ = s.redis.Del(context.WithoutCancel(ctx), cooldown).Err()
		}
	}()

	n, err := rand.Int(rand.Reader, big.NewInt(900000))
	if err != nil {
		return "", err
	}
	code := fmt.Sprintf("%06d", n.Int64()+100000)
	hash := s.hash(phone, code)
	payload, _ := json.Marshal(map[string]string{"purpose": "login"})

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	var challengeID, messageID string
	err = tx.QueryRow(ctx, `
		INSERT INTO otp_challenges(phone,purpose,code_hash,expires_at)
		VALUES($1,'login',$2,now()+make_interval(secs => $3))
		RETURNING id::text
	`, phone, hash, int(s.expiry.Seconds())).Scan(&challengeID)
	if err == nil {
		err = tx.QueryRow(ctx, `
			INSERT INTO sms_messages(phone,template_code,payload,provider,status,attempts)
			VALUES($1,$2,$3,$4,'sending',1)
			RETURNING id::text
		`, phone, template, payload, provider).Scan(&messageID)
	}
	if err != nil {
		return "", err
	}
	if err = tx.Commit(ctx); err != nil {
		return "", err
	}

	if err = s.sender.SendOTP(ctx, phone, code); err != nil {
		_, _ = s.db.Exec(context.WithoutCancel(ctx), `UPDATE sms_messages SET status='failed' WHERE id=$1`, messageID)
		_, _ = s.db.Exec(context.WithoutCancel(ctx), `UPDATE otp_challenges SET consumed_at=now() WHERE id=$1`, challengeID)
		return "", err
	}
	if _, err = s.db.Exec(ctx, `UPDATE sms_messages SET status='sent',sent_at=now() WHERE id=$1`, messageID); err != nil {
		return "", err
	}
	releaseCooldown = false
	return code, nil
}

func (s *OTPService) Verify(ctx context.Context, phone, code string) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	var challengeID, expectedHash string
	var attempts int
	err = tx.QueryRow(ctx, `
		SELECT id::text,code_hash,attempts
		FROM otp_challenges
		WHERE phone=$1 AND purpose='login' AND consumed_at IS NULL AND expires_at>now()
		ORDER BY created_at DESC
		LIMIT 1
		FOR UPDATE
	`, phone).Scan(&challengeID, &expectedHash, &attempts)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrInvalidOTP
	}
	if err != nil {
		return err
	}

	attempts++
	valid := subtle.ConstantTimeCompare([]byte(expectedHash), []byte(s.hash(phone, code))) == 1
	if !valid {
		_, err = tx.Exec(ctx, `
			UPDATE otp_challenges
			SET attempts=$2,consumed_at=CASE WHEN $2 >= $3 THEN now() ELSE consumed_at END
			WHERE id=$1
		`, challengeID, attempts, maxOTPAttempts)
		if err != nil {
			return err
		}
		if err = tx.Commit(ctx); err != nil {
			return err
		}
		return ErrInvalidOTP
	}

	_, err = tx.Exec(ctx, `
		UPDATE otp_challenges
		SET attempts=CASE WHEN id=$2 THEN $3 ELSE attempts END,consumed_at=now()
		WHERE phone=$1 AND purpose='login' AND consumed_at IS NULL
	`, phone, challengeID, attempts)
	if err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	_ = s.redis.Del(context.WithoutCancel(ctx), "otp:cooldown:"+phone).Err()
	return nil
}

func (s *OTPService) hash(phone, code string) string {
	sum := sha256.Sum256([]byte(phone + ":" + code + ":" + s.pepper))
	return hex.EncodeToString(sum[:])
}
