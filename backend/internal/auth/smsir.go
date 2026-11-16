package auth

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type SMSIRSender struct {
	APIKey, Parameter string
	TemplateID        int64
	Client            *http.Client
}

func (s SMSIRSender) SendOTP(ctx context.Context, phone, code string) error {
	parameter := s.Parameter
	if parameter == "" {
		parameter = "Code"
	}
	mobile := phone
	if strings.HasPrefix(mobile, "+98") {
		mobile = "0" + strings.TrimPrefix(mobile, "+98")
	}
	body, _ := json.Marshal(map[string]any{"mobile": mobile, "templateId": s.TemplateID, "parameters": []map[string]string{{"name": parameter, "value": code}}})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.sms.ir/v1/send/verify", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-API-KEY", s.APIKey)
	client := s.Client
	if client == nil {
		client = &http.Client{Timeout: 15 * time.Second}
	}
	response, err := client.Do(req)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	var result struct {
		Status  int    `json:"status"`
		Message string `json:"message"`
	}
	if err = json.NewDecoder(response.Body).Decode(&result); err != nil {
		return err
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 || result.Status != 1 {
		return fmt.Errorf("sms.ir verify failed: http=%d status=%s message=%s", response.StatusCode, strconv.Itoa(result.Status), result.Message)
	}
	return nil
}
