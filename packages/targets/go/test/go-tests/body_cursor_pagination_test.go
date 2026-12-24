package bodyco_test

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"example.invalid/bodyco-go"
	"example.invalid/bodyco-go/internal/requestconfig"
	"example.invalid/bodyco-go/option"
)

// A body sent once cannot be cloned for page 2: the auto-pager ends with
// ErrBodyNotReplayable after page 1 instead of panicking on a nil
// configuration, and sends no second request (UNCONFIRMED, ruling R43).
func TestBodyCursorOneShotBodyEndsWithAnError(t *testing.T) {
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		_, _ = io.Copy(io.Discard, r.Body)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":[{"id":"c1"}],"next_cursor":"c2"}`))
	}))
	defer server.Close()
	client := bodyco.NewClient(option.WithBaseURL(server.URL), option.WithMaxRetries(0))

	oneShot := struct{ io.Reader }{strings.NewReader(`{"status":"paid"}`)}
	pager := client.Charges.SearchAutoPaging(
		context.Background(),
		bodyco.ChargeSearchParams{},
		option.WithRequestBody("application/json", oneShot),
	)
	ids := []string{}
	for pager.Next() {
		ids = append(ids, pager.Current().ID)
	}
	if !errors.Is(pager.Err(), requestconfig.ErrBodyNotReplayable) || requests != 1 || len(ids) != 1 {
		t.Fatalf("charges %v after %d requests, err %v, want c1, one request and ErrBodyNotReplayable", ids, requests, pager.Err())
	}
}
