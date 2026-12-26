package authco_test

import (
	"bytes"
	"context"
	"errors"
	"log"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"conformance.invalid/authco-go"
	"conformance.invalid/authco-go/internal/apierror"
	"conformance.invalid/authco-go/option"
)

func TestTenConcurrentFirstRequestsMakeOneTokenRequest(t *testing.T) {
	client, server, transport := newOAuth(t, `,"expires_in":31`)
	var wg sync.WaitGroup
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := client.Records.Get(context.Background(), "r1"); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if got := server.tokenCalls.Load(); got != 1 {
		t.Fatalf("%d token requests", got)
	}
	request := server.tokenReqs[0]
	if request.Method != http.MethodPost || request.Header.Get("Authorization") != "Basic Y2lkOmNzZWNyZXQ=" {
		t.Fatalf("token request %s %q", request.Method, request.Header.Get("Authorization"))
	}
	if request.Header.Get("Content-Type") != "application/x-www-form-urlencoded" || request.Header.Get("X-Api-Key") != "" {
		t.Fatalf("token request headers %v", request.Header)
	}
	if server.tokenBodies[0] != "grant_type=client_credentials&scope=read" {
		t.Fatalf("token body %q", server.tokenBodies[0])
	}
	transport.mu.Lock()
	defer transport.mu.Unlock()
	isTokenHostSeen := false
	for _, host := range transport.hosts {
		isTokenHostSeen = isTokenHostSeen || host == "auth.conformance.invalid"
	}
	if !isTokenHostSeen {
		t.Fatalf("hosts %v", transport.hosts)
	}
	for _, authorization := range server.recordAuths {
		if authorization != "Bearer tok1" {
			t.Fatalf("authorization %q", authorization)
		}
	}
}

func TestTheDebugLogShowsTheTokenRequestWithoutItsSecrets(t *testing.T) {
	var output bytes.Buffer
	client, server, _ := newOAuth(t, `,"expires_in":3600,"refresh_token":"ref1"`,
		option.WithMaxRetries(1), option.WithDebugLog(log.New(&output, "", 0)))
	server.tokenStatus = func(call int32) int {
		if call == 1 {
			return http.StatusServiceUnavailable
		}
		return http.StatusOK
	}
	if _, err := client.Records.Get(context.Background(), "r1"); err != nil {
		t.Fatal(err)
	}
	logged := output.String()
	if got := strings.Count(logged, "POST /oauth/token"); got != 2 {
		t.Fatalf("%d token requests in the log, want both attempts: %s", got, logged)
	}
	if !strings.Contains(logged, "grant_type=client_credentials") || !strings.Contains(logged, `"access_token":"***"`) {
		t.Fatalf("log = %s, want the token request and its response", logged)
	}
	for _, secret := range []string{"csecret", "Y2lkOmNzZWNyZXQ=", "tok2", "ref1"} {
		if strings.Contains(logged, secret) {
			t.Fatalf("the log holds %q: %s", secret, logged)
		}
	}
	if server.recordAuths[0] != "Bearer tok2" {
		t.Fatalf("authorization %q", server.recordAuths[0])
	}
}

func TestTokenIsFetchedAgainOnceItIsStale(t *testing.T) {
	client, server, _ := newOAuth(t, `,"expires_in":31`)
	for i := 0; i < 2; i++ {
		if _, err := client.Records.Get(context.Background(), "r1"); err != nil {
			t.Fatal(err)
		}
	}
	if got := server.tokenCalls.Load(); got != 1 {
		t.Fatalf("%d token requests before it aged", got)
	}
	time.Sleep(1500 * time.Millisecond)
	if _, err := client.Records.Get(context.Background(), "r1"); err != nil {
		t.Fatal(err)
	}
	if got := server.tokenCalls.Load(); got != 2 {
		t.Fatalf("%d token requests after it aged", got)
	}
	if last := server.recordAuths[len(server.recordAuths)-1]; last != "Bearer tok2" {
		t.Fatalf("authorization %q", last)
	}
}

func TestNoExpiryKeepsTheTokenUntilItIsRejected(t *testing.T) {
	client, server, _ := newOAuth(t, `,"expires_in":"3599"`)
	for i := 0; i < 3; i++ {
		if _, err := client.Records.Get(context.Background(), "r1"); err != nil {
			t.Fatal(err)
		}
	}
	if got := server.tokenCalls.Load(); got != 1 {
		t.Fatalf("%d token requests", got)
	}
}

func TestTokenRequestIsRetriedLikeAnyRequest(t *testing.T) {
	client, server, _ := newOAuth(t, `,"expires_in":3600`, option.WithMaxRetries(2))
	server.tokenStatus = func(call int32) int {
		if call < 3 {
			return http.StatusServiceUnavailable
		}
		return http.StatusOK
	}
	if _, err := client.Records.Get(context.Background(), "r1"); err != nil {
		t.Fatal(err)
	}
	if got := server.tokenCalls.Load(); got != 3 {
		t.Fatalf("%d token requests", got)
	}
	keys := []string{}
	for _, request := range server.tokenReqs {
		keys = append(keys, request.Header.Get("Idempotency-Key"))
	}
	if !strings.HasPrefix(keys[0], "stainless-go-retry-") || keys[1] != keys[0] || keys[2] != keys[0] {
		t.Fatalf("token request keys %v", keys)
	}
}

func TestFailedTokenRequestIsNotRetriedByTheCall(t *testing.T) {
	for _, test := range []struct {
		name   string
		status int
		calls  int32
	}{
		{"a rejected request is sent once", http.StatusBadRequest, 1},
		{"an unavailable endpoint is tried with its own retries only", http.StatusServiceUnavailable, 3},
	} {
		t.Run(test.name, func(t *testing.T) {
			client, server, _ := newOAuth(t, "", option.WithMaxRetries(2))
			server.tokenStatus = func(int32) int { return test.status }
			if _, err := client.Records.Get(context.Background(), "r1"); err == nil {
				t.Fatal("the call succeeded")
			}
			if got := server.tokenCalls.Load(); got != test.calls {
				t.Fatalf("%d token requests, want %d", got, test.calls)
			}
			if len(server.recordAuths) != 0 {
				t.Fatalf("the call was sent without a token")
			}
		})
	}
}

func TestOptionsAppliedMoreThanOnceShareOneToken(t *testing.T) {
	t.Setenv("AUTHCO_CLIENT_ID", "cid")
	t.Setenv("AUTHCO_CLIENT_SECRET", "csecret")
	client, server, _ := newOAuth(t, `,"expires_in":3600`)
	var wg sync.WaitGroup
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := client.Records.Get(context.Background(), "r1", option.WithClientSecret("csecret")); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if got := server.tokenCalls.Load(); got != 1 {
		t.Fatalf("%d token requests", got)
	}
	for _, authorization := range server.recordAuths {
		if authorization != "Bearer tok1" {
			t.Fatalf("authorization %q", authorization)
		}
	}
	if len(server.recordAuths) != 5 {
		t.Fatalf("%d calls were sent", len(server.recordAuths))
	}
}

func TestTokenFailureIsTheNormalError(t *testing.T) {
	client, server, _ := newOAuth(t, "")
	server.tokenStatus = func(int32) int { return http.StatusBadRequest }
	_, err := client.Records.Get(context.Background(), "r1")
	apiErr, isBare := err.(*apierror.Error)
	if !isBare || apiErr.StatusCode != http.StatusBadRequest {
		t.Fatalf("error %T %v", err, err)
	}
	if len(server.recordAuths) != 0 {
		t.Fatalf("the call was sent without a token")
	}
}

func TestRejectedTokenIsReplacedAndTheCallSentOnce(t *testing.T) {
	client, server, _ := newOAuth(t, `,"expires_in":3600`)
	server.accepted = func(authorization string) bool { return authorization == "Bearer tok2" }
	if _, err := client.Records.Get(context.Background(), "r1"); err != nil {
		t.Fatal(err)
	}
	if got := server.tokenCalls.Load(); got != 2 {
		t.Fatalf("%d token requests", got)
	}
	if len(server.recordAuths) != 2 || server.recordAuths[0] != "Bearer tok1" || server.recordAuths[1] != "Bearer tok2" {
		t.Fatalf("authorizations %v", server.recordAuths)
	}
}

func TestSecondRejectionEndsTheCall(t *testing.T) {
	client, server, _ := newOAuth(t, `,"expires_in":3600`)
	server.accepted = func(string) bool { return false }
	_, err := client.Records.Get(context.Background(), "r1")
	var apiErr *apierror.Error
	if !errors.As(err, &apiErr) || apiErr.StatusCode != http.StatusUnauthorized {
		t.Fatalf("error %v", err)
	}
	if got := server.tokenCalls.Load(); got != 2 || len(server.recordAuths) != 2 {
		t.Fatalf("%d token requests, %d calls", got, len(server.recordAuths))
	}
}

func TestWithoutBothCredentialsNoTokenIsRequested(t *testing.T) {
	server := &oauthServer{tokenStatus: func(int32) int { return http.StatusOK }}
	doer, _ := newTestServer(t, server.handle)
	client := authco.NewClient(doer, option.WithMaxRetries(0), option.WithClientID("cid"))
	if _, err := client.Records.Get(context.Background(), "r1"); err != nil {
		t.Fatal(err)
	}
	if server.tokenCalls.Load() != 0 || server.recordAuths[0] != "" {
		t.Fatalf("a token was used")
	}
}
