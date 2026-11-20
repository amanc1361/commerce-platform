package basalam

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const (
	authorizeEndpoint = "https://basalam.com/accounts/sso"
	tokenEndpoint     = "https://auth.basalam.com/oauth/token"
	apiBase           = "https://openapi.basalam.com/v1/"
)

type Client struct {
	HTTP  *http.Client
	Token string
}

type TokenResponse struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	TokenType    string `json:"token_type"`
	ExpiresIn    int64  `json:"expires_in"`
	Scope        string `json:"scope"`
}

type Me struct {
	ID     int64  `json:"id"`
	Name   string `json:"name"`
	Vendor *struct {
		ID         int64  `json:"id"`
		Identifier string `json:"identifier"`
		Title      string `json:"title"`
		IsActive   *bool  `json:"is_active"`
	} `json:"vendor"`
}

type ProductResponse struct {
	ID       int64  `json:"id"`
	Title    string `json:"title"`
	Variants []struct {
		ID  *int64 `json:"id"`
		SKU string `json:"sku"`
	} `json:"variants"`
}

type ParcelPage struct {
	Data           []json.RawMessage `json:"data"`
	NextCursor     string            `json:"next_cursor"`
	PreviousCursor string            `json:"previous_cursor"`
}

type WebhookEvent struct {
	ID     int64  `json:"id"`
	Name   string `json:"name"`
	Scopes string `json:"scopes"`
}

type WebhookEventList struct {
	Data []WebhookEvent `json:"data"`
}

type WebhookResponse struct {
	ID int64 `json:"id"`
}

type Category struct {
	ID       int64      `json:"id"`
	Title    string     `json:"title"`
	Children []Category `json:"children"`
}

type CategoryList struct {
	Data []Category `json:"data"`
}

type UploadedFile struct {
	ID int64 `json:"id"`
}

func ExchangeCode(ctx context.Context, clientID, clientSecret, redirectURI, code string) (TokenResponse, error) {
	form := url.Values{
		"grant_type":    {"authorization_code"},
		"client_id":     {clientID},
		"client_secret": {clientSecret},
		"redirect_uri":  {redirectURI},
		"code":          {code},
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, tokenEndpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return TokenResponse{}, err
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	request.Header.Set("Accept", "application/json")
	var result TokenResponse
	if err = doJSON(&http.Client{Timeout: 15 * time.Second}, request, &result); err != nil {
		return TokenResponse{}, err
	}
	if strings.TrimSpace(result.AccessToken) == "" {
		return TokenResponse{}, errors.New("basalam token response has no access token")
	}
	return result, nil
}

func (c *Client) Me(ctx context.Context) (Me, error) {
	var result Me
	err := c.Request(ctx, http.MethodGet, "users/me", nil, &result)
	return result, err
}

func (c *Client) CreateProduct(ctx context.Context, vendorID int64, payload any) (ProductResponse, error) {
	var result ProductResponse
	err := c.Request(ctx, http.MethodPost, "vendors/"+strconv.FormatInt(vendorID, 10)+"/products", payload, &result)
	return result, err
}

func (c *Client) UpdateProduct(ctx context.Context, productID int64, payload any) (ProductResponse, error) {
	var result ProductResponse
	err := c.Request(ctx, http.MethodPatch, "products/"+strconv.FormatInt(productID, 10), payload, &result)
	return result, err
}

func (c *Client) UpdateVariation(ctx context.Context, productID, variationID int64, payload any) error {
	return c.Request(ctx, http.MethodPatch, "products/"+strconv.FormatInt(productID, 10)+"/variations/"+strconv.FormatInt(variationID, 10), payload, &map[string]any{})
}

func (c *Client) Parcels(ctx context.Context, cursor string) (ParcelPage, error) {
	endpoint := "vendor-parcels?per_page=30&sort=" + url.QueryEscape("estimate_send_at:desc")
	if cursor != "" {
		endpoint += "&cursor=" + url.QueryEscape(cursor)
	}
	var result ParcelPage
	err := c.Request(ctx, http.MethodGet, endpoint, nil, &result)
	return result, err
}

func (c *Client) SetPreparation(ctx context.Context, parcelID int64) error {
	return c.Request(ctx, http.MethodPost, "vendor-parcels/"+strconv.FormatInt(parcelID, 10)+"/set-preparation", nil, &map[string]any{})
}

func (c *Client) SetPosted(ctx context.Context, parcelID int64, shippingMethod int64, trackingCode string) error {
	payload := map[string]any{"shipping_method": shippingMethod}
	if strings.TrimSpace(trackingCode) != "" {
		payload["tracking_code"] = strings.TrimSpace(trackingCode)
	}
	return c.Request(ctx, http.MethodPost, "vendor-parcels/"+strconv.FormatInt(parcelID, 10)+"/set-posted", payload, &map[string]any{})
}

func (c *Client) WebhookEvents(ctx context.Context) ([]WebhookEvent, error) {
	var result WebhookEventList
	err := c.Request(ctx, http.MethodGet, "webhooks/events", nil, &result)
	return result.Data, err
}

func (c *Client) CreateWebhook(ctx context.Context, eventIDs []int64, endpoint, headers string) (int64, error) {
	var result WebhookResponse
	err := c.Request(ctx, http.MethodPost, "webhooks", map[string]any{
		"event_ids": eventIDs, "request_method": "POST", "url": endpoint,
		"request_headers": headers, "is_active": true, "register_me": true,
	}, &result)
	return result.ID, err
}

func (c *Client) Categories(ctx context.Context) ([]Category, error) {
	var result CategoryList
	err := c.Request(ctx, http.MethodGet, "categories", nil, &result)
	return result.Data, err
}

func (c *Client) UploadProductPhoto(ctx context.Context, fileName, contentType string, content []byte) (int64, error) {
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	partHeader := make(textproto.MIMEHeader)
	partHeader.Set("Content-Disposition", `form-data; name="file"; filename="`+strings.ReplaceAll(filepath.Base(fileName), `"`, "")+`"`)
	partHeader.Set("Content-Type", contentType)
	part, err := writer.CreatePart(partHeader)
	if err != nil {
		return 0, err
	}
	if _, err = part.Write(content); err != nil {
		return 0, err
	}
	if err = writer.WriteField("file_type", "product.photo"); err != nil {
		return 0, err
	}
	if err = writer.Close(); err != nil {
		return 0, err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, apiBase+"files", &body)
	if err != nil {
		return 0, err
	}
	request.Header.Set("Authorization", "Bearer "+c.Token)
	request.Header.Set("Accept", "application/json")
	request.Header.Set("Content-Type", writer.FormDataContentType())
	client := c.HTTP
	if client == nil {
		client = &http.Client{Timeout: 30 * time.Second}
	}
	var result UploadedFile
	if err = doJSON(client, request, &result); err != nil {
		return 0, err
	}
	if result.ID <= 0 {
		return 0, errors.New("basalam upload response has no file id")
	}
	return result.ID, nil
}

func (c *Client) Request(ctx context.Context, method, endpoint string, body, target any) error {
	parsed, err := url.Parse(apiBase + strings.TrimLeft(endpoint, "/"))
	if err != nil || parsed.Scheme != "https" || parsed.Host != "openapi.basalam.com" || !strings.HasPrefix(parsed.Path, "/v1/") {
		return errors.New("invalid basalam api endpoint")
	}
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
	client := c.HTTP
	if client == nil {
		client = &http.Client{Timeout: 15 * time.Second}
	}
	return doJSON(client, request, target)
}

func doJSON(client *http.Client, request *http.Request, target any) error {
	response, err := client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		limited, _ := io.ReadAll(io.LimitReader(response.Body, 16<<10))
		return fmt.Errorf("basalam api returned %d: %s", response.StatusCode, strings.TrimSpace(string(limited)))
	}
	if response.StatusCode == http.StatusNoContent || target == nil {
		return nil
	}
	return json.NewDecoder(io.LimitReader(response.Body, 4<<20)).Decode(target)
}
