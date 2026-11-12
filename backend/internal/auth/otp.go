package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"time"

	"github.com/redis/go-redis/v9"
)

var ErrRateLimited = errors.New("rate limited")
var ErrInvalidOTP = errors.New("invalid or expired otp")

type Sender interface {
	SendOTP(context.Context, string, string) error
}
type ConsoleSender struct{}

func (ConsoleSender) SendOTP(_ context.Context, phone, _ string) error {
	slog.Info("development otp requested", "phone_suffix", phone[len(phone)-4:])
	return nil
}

type OTPService struct {
	redis  *redis.Client
	sender Sender
	expiry time.Duration
	pepper string
}

func NewOTPService(client *redis.Client, sender Sender, expiry time.Duration, pepper string) *OTPService {
	return &OTPService{client, sender, expiry, pepper}
}

func (s *OTPService) Request(ctx context.Context, phone string) (string, error) {
	cooldown := "otp:cooldown:" + phone
	if ok, _ := s.redis.SetNX(ctx, cooldown, "1", 60*time.Second).Result(); !ok {
		return "", ErrRateLimited
	}
	n, err := rand.Int(rand.Reader, big.NewInt(900000))
	if err != nil {
		return "", err
	}
	code := fmt.Sprintf("%06d", n.Int64()+100000)
	hash := s.hash(phone, code)
	pipe := s.redis.TxPipeline()
	pipe.HSet(ctx, "otp:"+phone, "hash", hash, "attempts", 0)
	pipe.Expire(ctx, "otp:"+phone, s.expiry)
	if _, err = pipe.Exec(ctx); err != nil {
		return "", err
	}
	if err = s.sender.SendOTP(ctx, phone, code); err != nil {
		s.redis.Del(ctx, "otp:"+phone)
		return "", err
	}
	return code, nil
}

func (s *OTPService) Verify(ctx context.Context, phone, code string) error {
	key := "otp:" + phone
	values, err := s.redis.HMGet(ctx, key, "hash", "attempts").Result()
	if err != nil || values[0] == nil {
		return ErrInvalidOTP
	}
	attempts, _ := s.redis.HIncrBy(ctx, key, "attempts", 1).Result()
	if attempts > 5 {
		s.redis.Del(ctx, key)
		return ErrInvalidOTP
	}
	if values[0].(string) != s.hash(phone, code) {
		return ErrInvalidOTP
	}
	s.redis.Del(ctx, key)
	return nil
}

func (s *OTPService) hash(phone, code string) string {
	sum := sha256.Sum256([]byte(phone + ":" + code + ":" + s.pepper))
	return hex.EncodeToString(sum[:])
}
