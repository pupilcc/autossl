package dooki

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
)

const webhook = "https://dashboard.dooki.cloud/api/v1/integrations/certimate/webhook"

var (
	ErrToken       = errors.New("check DOOKI_API_TOKEN, ssl:write and zone access")
	ErrRateLimited = errors.New("Dooki upload rate limit exceeded")
	ErrRejected    = errors.New("check the certificate, private key and Dooki zone coverage")
	retryAt        atomic.Int64
)

var client = &http.Client{
	Timeout: 15 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

func Configured() bool {
	return strings.TrimSpace(os.Getenv("DOOKI_API_TOKEN")) != ""
}

func Upload(ctx context.Context, domain string, chain, key []byte) (bool, error) {
	token := strings.TrimSpace(os.Getenv("DOOKI_API_TOKEN"))
	if token == "" {
		return false, ErrToken
	}
	if time.Now().UnixMilli() < retryAt.Load() {
		return false, ErrRateLimited
	}
	body, err := json.Marshal(map[string]string{
		"domain":  domain,
		"cert":    string(chain),
		"privkey": string(key),
	})
	if err != nil {
		return false, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, webhook, bytes.NewReader(body))
	if err != nil {
		return false, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return false, errors.New("Dooki upload request failed")
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusUnauthorized, http.StatusForbidden:
		return false, ErrToken
	case http.StatusTooManyRequests:
		header := resp.Header.Get("Retry-After")
		if seconds, err := strconv.ParseUint(header, 10, 32); err == nil {
			retryAt.Store(time.Now().Add(time.Duration(seconds) * time.Second).UnixMilli())
		} else if until, err := http.ParseTime(header); err == nil {
			retryAt.Store(until.UnixMilli())
		}
		return false, ErrRateLimited
	case http.StatusBadRequest, http.StatusNotFound, http.StatusUnprocessableEntity:
		return false, ErrRejected
	case http.StatusOK:
		var result struct {
			OK      bool `json:"ok"`
			Changed bool `json:"changed"`
		}
		if err := json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(&result); err != nil || !result.OK {
			return false, errors.New("invalid Dooki upload response")
		}
		return result.Changed, nil
	default:
		return false, fmt.Errorf("Dooki upload returned HTTP %d", resp.StatusCode)
	}
}
