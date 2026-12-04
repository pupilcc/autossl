package acme

import (
	"errors"
	"os/exec"
	"slices"
	"testing"
)

func TestExecIssueExitStatus(t *testing.T) {
	if err := execIssue(exec.Command("sh", "-c", "exit 1")); err == nil {
		t.Fatal("expected non-cron command failure")
	}

	if err := execIssue(exec.Command("sh", "-c", "exit 1", "--cron")); err != nil {
		t.Fatalf("expected cron exit status 1 to succeed: %v", err)
	}
}

func TestExecIssueIncorrectTXTRecord(t *testing.T) {
	cmd := exec.Command("sh", "-c", "echo 'Verification error details: Incorrect TXT record'; exit 1")
	if err := execIssue(cmd); !errors.Is(err, ErrIncorrectTXTRecord) {
		t.Fatalf("execIssue() error = %v, want %v", err, ErrIncorrectTXTRecord)
	}
}

func TestPerDomainAlias(t *testing.T) {
	tests := map[string]string{
		"*.latticeway.com": "latticeway.com.autossl.in",
		"latticeway.com":   "latticeway.com.autossl.in",
		"*.Example.COM.":   "example.com.autossl.in",
	}

	for domain, want := range tests {
		if got := perDomainAlias(domain, "AUTOSSL.IN."); got != want {
			t.Errorf("perDomainAlias(%q) = %q, want %q", domain, got, want)
		}
	}
}

func TestIssueArgs(t *testing.T) {
	got := issueArgs([]string{"latticeway.com", "*.latticeway.com"}, "dns_cf", "latticeway.com.autossl.in", "3072")
	want := []string{"--issue", "--dns", "dns_cf", "-d", "latticeway.com", "-d", "*.latticeway.com", "--challenge-alias", "latticeway.com.autossl.in", "--challenge-alias", "latticeway.com.autossl.in", "--keylength", "3072"}
	if !slices.Equal(got, want) {
		t.Fatalf("issueArgs() = %q, want %q", got, want)
	}
}

func TestParseKeyLength(t *testing.T) {
	for input, want := range map[string]string{"": "ec-384", "ec-384": "ec-384", "ec-256": "ec-256", "2048": "2048", "3072": "3072", "4096": "4096"} {
		if got, err := ParseKeyLength(input); err != nil || got != want {
			t.Errorf("ParseKeyLength(%q) = %q, %v; want %q", input, got, err, want)
		}
	}
	if _, err := ParseKeyLength("1024"); err == nil {
		t.Fatal("accepted unsupported key length")
	}
}

func TestExecIssueSetsHTTPHeader(t *testing.T) {
	cmd := exec.Command("sh", "-c", "test -f \"$HTTP_HEADER\" && test \"$AUTOSSL_TEST_ENV\" = kept")
	cmd.Env = append(cmd.Environ(), "AUTOSSL_TEST_ENV=kept")
	if err := execIssue(cmd); err != nil {
		t.Fatalf("expected HTTP_HEADER to reference a temporary file: %v", err)
	}
}
