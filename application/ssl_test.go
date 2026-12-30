package application

import (
	"autossl/infrastructure/acme"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
)

func TestIssueResponse(t *testing.T) {
	failure := &acme.DNSValidationError{
		Err: acme.ErrDNSNXDomain, Record: "_acme-challenge.example.com", Target: "_acme-challenge.alias.com",
	}
	for _, stream := range []bool{false, true} {
		req := httptest.NewRequest(http.MethodPost, "/generate", nil)
		if stream {
			req.Header.Set("Accept", "application/x-ndjson")
		}
		rec := httptest.NewRecorder()
		c := echo.New().NewContext(req, rec)
		err := runCertificateIssue(c, http.StatusOK, func(report func(string)) error {
			report("verify")
			if stream && (!rec.Flushed || !strings.Contains(rec.Body.String(), `"step":"verify"`)) {
				t.Fatal("missing live progress")
			}
			return failure
		})
		if err != nil {
			t.Fatal(err)
		}
		lines := strings.Split(strings.TrimSpace(rec.Body.String()), "\n")
		if stream && (rec.Code != 200 || len(lines) != 3) || !stream && (rec.Code != 400 || len(lines) != 1) {
			t.Fatalf("unexpected response %d %q", rec.Code, lines)
		}
		var last map[string]any
		if err := json.Unmarshal([]byte(lines[len(lines)-1]), &last); err != nil || last["code"] != "acme_dns_nxdomain" ||
			last["record"] != failure.Record || last["target"] != failure.Target || stream && last["ok"] != false {
			t.Fatalf("unexpected result %v", last)
		}
	}
}

func TestRekeyResponse(t *testing.T) {
	for _, stream := range []bool{false, true} {
		req := httptest.NewRequest(http.MethodPost, "/example/rekey", nil)
		if stream {
			req.Header.Set("Accept", "application/x-ndjson")
		}
		rec := httptest.NewRecorder()
		c := echo.New().NewContext(req, rec)
		err := runCertificateIssue(c, http.StatusNoContent, func(report func(string)) error { return nil })
		if err != nil || stream && !strings.Contains(rec.Body.String(), `"ok":true`) || !stream && (rec.Code != 204 || rec.Body.Len() != 0) {
			t.Fatalf("unexpected response %d %q %v", rec.Code, rec.Body.String(), err)
		}
	}
}

func TestIssueStreamHidesCommandErrors(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/generate", nil)
	req.Header.Set("Accept", "application/x-ndjson")
	rec := httptest.NewRecorder()
	c := echo.New().NewContext(req, rec)
	err := runCertificateIssue(c, http.StatusOK, func(report func(string)) error { return errors.New("secret path") })
	if err != nil || strings.Contains(rec.Body.String(), "secret") || !strings.Contains(rec.Body.String(), `"ok":false`) {
		t.Fatalf("unexpected result %q %v", rec.Body.String(), err)
	}
}
