package acme

import (
	"bytes"
	"errors"
	"strings"
)

var ErrDNSNXDomain = errors.New("DNS verification failed: TXT lookup returned NXDOMAIN")

type DNSValidationError struct {
	Err    error
	Record string
	Target string
}

func (e *DNSValidationError) Error() string { return e.Err.Error() }
func (e *DNSValidationError) Unwrap() error { return e.Err }

type issueOutput struct {
	domains []string
	alias   string
	report  func(string)
	pending []byte
	last    string
	err     error
}

func (o *issueOutput) Write(p []byte) (int, error) {
	o.pending = append(o.pending, p...)
	for {
		line, rest, found := bytes.Cut(o.pending, []byte{'\n'})
		if !found {
			if len(o.pending) > 64*1024 {
				o.pending = nil
			}
			return len(p), nil
		}
		o.line(string(line))
		o.pending = rest
	}
}

func (o *issueOutput) validationError(line string, cause error) {
	failure := &DNSValidationError{Err: cause}
	line = strings.ToLower(line)
	for _, domain := range o.domains {
		record := "_acme-challenge." + strings.TrimPrefix(strings.ToLower(domain), "*.")
		if strings.Contains(line, record) && len(record) > len(failure.Record) {
			failure.Record = record
		}
	}
	if failure.Record == "" && len(o.domains) > 0 {
		failure.Record = "_acme-challenge." + o.domains[0]
	}
	if o.alias != "" {
		failure.Target = "_acme-challenge." + o.alias
	}
	o.err = failure
}

func (o *issueOutput) line(line string) {
	var step string
	switch {
	case len(o.domains) > 0 && strings.Contains(line, "NXDOMAIN looking up TXT"):
		o.validationError(line, ErrDNSNXDomain)
		step = "validation_failed"
	case strings.Contains(line, "Incorrect TXT record"):
		o.validationError(line, ErrIncorrectTXTRecord)
		step = "validation_failed"
	case o.report == nil:
		return
	case strings.Contains(line, "Creating domain key"):
		step = "key"
	case strings.Contains(line, "Getting domain auth token"), strings.Contains(line, "Getting webroot for domain"):
		step = "order"
	case strings.Contains(line, "Adding TXT value"):
		step = "add_txt"
	case strings.Contains(line, "check each DNS record"), strings.Contains(line, "Checking for domain"):
		step = "check_dns"
	case strings.Contains(line, "Verifying:"):
		step = "verify"
	case strings.Contains(line, "Pending. The CA is processing"):
		step = "pending"
	case strings.Contains(line, "Removing DNS records"):
		step = "cleanup"
	case strings.Contains(line, "finalize the order"):
		step = "finalize"
	case strings.Contains(line, "Downloading cert"):
		step = "download"
	default:
		return
	}
	if o.report != nil && step != o.last {
		o.report(step)
		o.last = step
	}
}
