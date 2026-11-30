package payment

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
)

var ErrUnavailable = errors.New("payment gateway is unavailable")
var ErrStartFailed = errors.New("payment gateway could not initiate payment")

var ErrDeclined = errors.New("payment was not completed")

type Request struct {
	OrderID, CallbackURL, Description, IdempotencyKey string
	AmountRial                                        int64
}
type Result struct{ Authority, PaymentURL string }
type Provider interface {
	Create(context.Context, Request) (Result, error)
	Verify(context.Context, string, int64) error
}

type Zibal struct {
	Merchant string
	Client   *http.Client
}

func (z Zibal) Create(ctx context.Context, in Request) (Result, error) {
	if in.AmountRial <= 0 {
		return Result{}, errors.New("invalid rial amount")
	}
	var out struct {
		TrackID int64 `json:"trackId"`
		Result  int
	}
	err := z.call(ctx, "https://gateway.zibal.ir/v1/request", map[string]any{"merchant": z.Merchant, "amount": in.AmountRial, "callbackUrl": in.CallbackURL, "orderId": in.OrderID, "description": in.Description}, &out)
	if err != nil {
		return Result{}, fmt.Errorf("%w: %w", ErrStartFailed, err)
	}
	if out.Result != 100 || out.TrackID <= 0 {
		return Result{}, fmt.Errorf("%w: zibal result %d", ErrStartFailed, out.Result)
	}
	authority := fmt.Sprint(out.TrackID)
	return Result{Authority: authority, PaymentURL: "https://gateway.zibal.ir/start/" + authority}, nil
}
func (z Zibal) Verify(ctx context.Context, authority string, amountRial int64) error {
	if amountRial <= 0 {
		return errors.New("invalid rial amount")
	}
	var out struct {
		Result int
		Amount int64
	}
	if err := z.call(ctx, "https://gateway.zibal.ir/v1/verify", map[string]any{"merchant": z.Merchant, "trackId": authority}, &out); err != nil {
		return err
	}
	if out.Result == 202 {
		return ErrDeclined
	}
	if out.Result == 201 {
		var inquiry struct {
			Result, Status int
			Amount         int64
		}
		if err := z.call(ctx, "https://gateway.zibal.ir/v1/inquiry", map[string]any{"merchant": z.Merchant, "trackId": authority}, &inquiry); err != nil {
			return err
		}
		if inquiry.Result != 100 || inquiry.Status != 1 {
			return errors.New("previous zibal verification could not be confirmed")
		}
		out.Amount = inquiry.Amount
	} else if out.Result != 100 {
		return fmt.Errorf("zibal verify failed: %d", out.Result)
	}
	if out.Amount != amountRial {
		return fmt.Errorf("zibal amount mismatch")
	}
	return nil
}
func (z Zibal) call(ctx context.Context, endpoint string, body, out any) error {
	client := z.Client
	if client == nil {
		client = &http.Client{Timeout: 15 * time.Second}
	}
	var buffer bytes.Buffer
	if err := json.NewEncoder(&buffer).Encode(body); err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, &buffer)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return fmt.Errorf("payment provider returned %d", res.StatusCode)
	}
	return json.NewDecoder(res.Body).Decode(out)
}

type Mock struct{ BaseURL string }

func (m Mock) Create(_ context.Context, in Request) (Result, error) {
	digest := sha256.Sum256([]byte(in.IdempotencyKey))
	authority := fmt.Sprintf("mock-%s-%x", strings.ReplaceAll(in.OrderID, "-", ""), digest[:4])
	return Result{Authority: authority, PaymentURL: strings.TrimRight(m.BaseURL, "/") + "/api/v1/payments/mock/" + authority + "/complete"}, nil
}
func (Mock) Verify(_ context.Context, authority string, amountRial int64) error {
	if !strings.HasPrefix(authority, "mock-") || amountRial <= 0 {
		return errors.New("mock payment verification failed")
	}
	return nil
}

type Disabled struct{}

func (Disabled) Create(context.Context, Request) (Result, error) {
	return Result{}, ErrUnavailable
}
func (Disabled) Verify(context.Context, string, int64) error {
	return errors.New("payment provider is disabled")
}
