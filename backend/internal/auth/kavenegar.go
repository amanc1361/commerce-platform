package auth

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type KavenegarSender struct {
	APIKey, Template string
	Client           *http.Client
}

func (s KavenegarSender) SendOTP(ctx context.Context, phone, code string) error {
	client := s.Client
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	endpoint := "https://api.kavenegar.com/v1/" + url.PathEscape(s.APIKey) + "/verify/lookup.json"
	form := url.Values{"receptor": {strings.TrimPrefix(phone, "+")}, "token": {code}, "template": {s.Template}}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return fmt.Errorf("SMS provider returned status %d", res.StatusCode)
	}
	return nil
}
