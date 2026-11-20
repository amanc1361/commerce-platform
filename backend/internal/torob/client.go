package torob

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	shopAPIBase = "https://api.torob.com/shop-api/v1/"
	webhookURL  = "https://api.torob.com/update/webhook/v1/"
)

type Client struct {
	HTTP   *http.Client
	Token  string
	Domain string
}

type ShopStatus struct {
	Domain         string `json:"domain"`
	Name           string `json:"name"`
	ShopStatus     string `json:"shop_status"`
	ProductSummary struct {
		CalculatedAt        *time.Time `json:"calculated_at"`
		Total               int        `json:"total"`
		Available           int        `json:"available"`
		NotAvailable        int        `json:"not_available"`
		NotAccessible       int        `json:"not_accessible"`
		NotActive           int        `json:"not_active"`
		Deleted             int        `json:"deleted"`
		NotAccessibleErrors []struct {
			ErrorTitle string `json:"error_title"`
			Count      int    `json:"count"`
		} `json:"not_accessible_errors"`
	} `json:"product_summary"`
}

type ShopProduct struct {
	ProductID    string    `json:"product_id"`
	PageURL      string    `json:"page_url"`
	Statuses     []string  `json:"statuses"`
	Price        int64     `json:"price"`
	Availability bool      `json:"availability"`
	ErrorTitle   string    `json:"error_title"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type ShopProductPage struct {
	Previous *string       `json:"previous"`
	Next     *string       `json:"next"`
	Results  []ShopProduct `json:"results"`
}

type ShopProductFilter struct {
	ProductIDs   []string `json:"product_ids,omitempty"`
	Status       string   `json:"status,omitempty"`
	UpdatedSince string   `json:"updated_since,omitempty"`
}

func (s *Service) ShopClient(ctx context.Context) (*Client, error) {
	settings, err := s.Settings(ctx)
	if err != nil {
		return nil, err
	}
	if !settings.Enabled || !settings.ShopAPIEnabled || settings.ShopAPIToken == "" {
		return nil, ErrDisabled
	}
	return &Client{HTTP: &http.Client{Timeout: 12 * time.Second}, Token: settings.ShopAPIToken, Domain: settings.Domain}, nil
}

func (c *Client) Shop(ctx context.Context) (ShopStatus, error) {
	var result ShopStatus
	err := c.request(ctx, http.MethodGet, shopAPIBase+"shop/", nil, &result)
	return result, err
}

func (c *Client) Products(ctx context.Context, filter ShopProductFilter, pageSize int, cursor string) (ShopProductPage, error) {
	if pageSize < 1 {
		pageSize = 100
	}
	if pageSize > 500 {
		pageSize = 500
	}
	endpoint := shopAPIBase + "products/?page_size=" + fmt.Sprintf("%d", pageSize)
	if cursor != "" {
		endpoint += "&cursor=" + url.QueryEscape(cursor)
	}
	var result ShopProductPage
	err := c.request(ctx, http.MethodPost, endpoint, filter, &result)
	return result, err
}

func (c *Client) SetProductsActive(ctx context.Context, productIDs []string, active bool) (map[string]any, error) {
	if len(productIDs) < 1 || len(productIDs) > 5000 {
		return nil, errors.New("product_ids must contain 1 to 5000 items")
	}
	action := "deactivate"
	if active {
		action = "activate"
	}
	result := map[string]any{}
	err := c.request(ctx, http.MethodPost, shopAPIBase+"products/"+action+"/", map[string]any{"product_ids": productIDs}, &result)
	return result, err
}

func (c *Client) request(ctx context.Context, method, endpoint string, body any, target any) error {
	parsed, err := url.Parse(endpoint)
	if err != nil || parsed.Scheme != "https" || parsed.Host != "api.torob.com" || !strings.HasPrefix(parsed.Path, "/shop-api/v1/") {
		return errors.New("invalid torob shop api endpoint")
	}
	query := parsed.Query()
	if c.Domain != "" {
		query.Set("domain", c.Domain)
	}
	parsed.RawQuery = query.Encode()
	var reader io.Reader
	if body != nil {
		encoded, encodeErr := json.Marshal(body)
		if encodeErr != nil {
			return encodeErr
		}
		reader = bytes.NewReader(encoded)
	}
	request, err := http.NewRequestWithContext(ctx, method, parsed.String(), reader)
	if err != nil {
		return err
	}
	request.Header.Set("Authorization", "Bearer "+c.Token)
	request.Header.Set("Accept", "application/json")
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	response, err := c.HTTP.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		limited, _ := io.ReadAll(io.LimitReader(response.Body, 8<<10))
		return fmt.Errorf("torob shop api returned %d: %s", response.StatusCode, strings.TrimSpace(string(limited)))
	}
	return json.NewDecoder(io.LimitReader(response.Body, 2<<20)).Decode(target)
}

func sendWebhook(ctx context.Context, token string, items []map[string]string) error {
	payload, err := json.Marshal(map[string]any{"items": items})
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, webhookURL, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	request.Header.Set("Authorization", "Bearer "+token)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")
	response, err := (&http.Client{Timeout: 12 * time.Second}).Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		limited, _ := io.ReadAll(io.LimitReader(response.Body, 8<<10))
		return fmt.Errorf("torob webhook returned %d: %s", response.StatusCode, strings.TrimSpace(string(limited)))
	}
	return nil
}
