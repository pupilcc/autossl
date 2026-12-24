package api

import (
	"github.com/labstack/echo/v4"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestDookiSettings(t *testing.T) {
	wd, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Chdir(t.TempDir()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chdir(wd) })
	t.Setenv("DOWNLOAD_AUTH_ENABLED", "false")
	e := echo.New()
	if err := SSLRoutes(e); err != nil {
		t.Fatal(err)
	}
	request := func(method, body string, status int) string {
		t.Helper()
		req := httptest.NewRequest(method, "/dooki/settings", strings.NewReader(body))
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		if rec.Code != status || strings.Contains(rec.Body.String(), "secret") {
			t.Fatalf("%s returned %d or exposed the token", method, rec.Code)
		}
		return strings.TrimSpace(rec.Body.String())
	}
	if request("GET", "", 200) != `{"configured":false}` {
		t.Fatal("expected no token")
	}
	request("PUT", `{"token":"secret"}`, 204)
	request("PUT", `{"token":" new-secret "}`, 204)
	request("PUT", `{"token":" "}`, 400)
	request("PUT", `{"token":"Bearer secret"}`, 400)
	request("PUT", `{"token":"secret\ninvalid"}`, 400)
	if request("GET", "", 200) != `{"configured":true}` {
		t.Fatal("missing token status")
	}
	info, err := os.Stat("data/dooki.token")
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("expected a private token file")
	}
	if token, err := os.ReadFile("data/dooki.token"); err != nil || string(token) != "new-secret" {
		t.Fatal("invalid input must preserve the replacement token")
	}
	request("DELETE", "", 204)
	if request("GET", "", 200) != `{"configured":false}` {
		t.Fatal("token not removed")
	}
}

func TestDownloadAuth(t *testing.T) {
	e := echo.New()
	handler := downloadAuth("secret")(func(c echo.Context) error {
		return c.NoContent(http.StatusNoContent)
	})

	for _, test := range []struct {
		authorization string
		want          int
	}{
		{"", http.StatusUnauthorized},
		{"Bearer wrong", http.StatusUnauthorized},
		{"Bearer secret", http.StatusNoContent},
	} {
		req := httptest.NewRequest(http.MethodGet, "/dl/file.crt", nil)
		req.Header.Set(echo.HeaderAuthorization, test.authorization)
		rec := httptest.NewRecorder()
		err := handler(e.NewContext(req, rec))
		if err != nil {
			e.HTTPErrorHandler(err, e.NewContext(req, rec))
		}
		if rec.Code != test.want {
			t.Fatalf("Authorization %q returned %d, want %d", test.authorization, rec.Code, test.want)
		}
	}
}
