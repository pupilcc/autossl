package acme

import (
	"errors"
	"os/exec"
	"slices"
	"testing"
)

func TestExecIssueExitStatus(t *testing.T) {
	if err := execIssue(exec.Command("sh", "-c", "exit 1"), nil); err == nil {
		t.Fatal("expected non-cron command failure")
	}

	if err := execIssue(exec.Command("sh", "-c", "exit 1", "--cron"), nil); err != nil {
		t.Fatalf("expected cron exit status 1 to succeed: %v", err)
	}
}

func TestExecIssueIncorrectTXTRecord(t *testing.T) {
	cmd := exec.Command("sh", "-c", "echo 'Verification error details: Incorrect TXT record'; exit 1")
	if err := execIssue(cmd, nil); !errors.Is(err, ErrIncorrectTXTRecord) {
		t.Fatalf("execIssue() error = %v, want %v", err, ErrIncorrectTXTRecord)
	}
}

func TestIssueOutput(t *testing.T) {
	var steps []string
	out := &issueOutput{
		domains: []string{"example.com", "*.example.com"},
		alias:   "example.com.alias.com",
		report:  func(step string) { steps = append(steps, step) },
	}
	out.Write([]byte("[UTC] Adding TXT value: secret for domain: _acme-challenge.example.com.alias.com\n[UTC] Verif"))
	if !slices.Equal(steps, []string{"add_txt"}) {
		t.Fatalf("expected immediate progress, got %q", steps)
	}
	out.Write([]byte("ying: example.com\n[UTC] Pending. The CA is processing your order, please wait. (1/30)\n"))
	out.Write([]byte("CF_Token=secret\n[UTC] example.com: Invalid status. Verification error details: DNS problem: NX"))
	out.Write([]byte("DOMAIN looking up TXT for _acme-challenge.example.com - check that a DNS record exists for this domain\n[UTC] Removing DNS records.\n[UTC] Removing txt: secret\n"))
	if !slices.Equal(steps, []string{"add_txt", "verify", "pending", "validation_failed", "cleanup"}) {
		t.Fatalf("unexpected progress %q", steps)
	}
	var failure *DNSValidationError
	if !errors.As(out.err, &failure) || !errors.Is(failure, ErrDNSNXDomain) ||
		failure.Record != "_acme-challenge.example.com" || failure.Target != "_acme-challenge.example.com.alias.com" {
		t.Fatalf("unexpected DNS error %#v", failure)
	}
}

func TestExecIssueNXDomain(t *testing.T) {
	out := &issueOutput{domains: []string{"example.org", "*.other.example.org"}, alias: "alias.com"}
	cmd := exec.Command("sh", "-c", "printf 'DNS problem: NXDOMAIN looking up TXT for _acme-challenge.other.example.org' >&2; exit 1")
	var failure *DNSValidationError
	if err := execIssue(cmd, out); !errors.As(err, &failure) ||
		failure.Record != "_acme-challenge.other.example.org" || failure.Target != "_acme-challenge.alias.com" {
		t.Fatalf("unexpected DNS error %v", err)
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
	if err := execIssue(cmd, nil); err != nil {
		t.Fatalf("expected HTTP_HEADER to reference a temporary file: %v", err)
	}
}
