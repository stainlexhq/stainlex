package linkco_test

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"

	"example.invalid/linkco-go"
	"example.invalid/linkco-go/option"
)

// pageTransfers lists every transfer of a GET /transfers server whose first page answers with the
// Link header made by link from the server's URL, and whose page 2 ends the list. It returns the
// transfers' ids and each request's query.
func pageTransfers(t *testing.T, link func(serverURL string) string) ([]string, []url.Values) {
	t.Helper()
	queries := []url.Values{}
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		queries = append(queries, r.URL.Query())
		w.Header().Set("Content-Type", "application/json")
		if len(queries) > 3 {
			w.WriteHeader(http.StatusTeapot)
			return
		}
		if r.URL.Query().Get("page") == "" {
			w.Header().Set("Link", link(server.URL))
			_, _ = w.Write([]byte(`{"data":[{"id":"t1"}]}`))
			return
		}
		_, _ = w.Write([]byte(fmt.Sprintf(`{"data":[{"id":"t%s"}]}`, r.URL.Query().Get("page"))))
	}))
	defer server.Close()
	client := linkco.NewClient(option.WithBaseURL(server.URL), option.WithMaxRetries(0))

	ids := []string{}
	pager := client.Transfers.ListAutoPaging(context.Background(), linkco.TransferListParams{})
	for pager.Next() {
		ids = append(ids, pager.Current().ID)
	}
	if err := pager.Err(); err != nil {
		t.Fatalf("transfers %v %v %v", ids, queries, err)
	}
	return ids, queries
}

// requireSecondPage fails unless the list took two requests and the second sent the query want.
func requireSecondPage(t *testing.T, ids []string, queries []url.Values, want url.Values) {
	t.Helper()
	if len(queries) != 2 || queries[1].Encode() != want.Encode() || len(ids) != 2 {
		t.Fatalf("transfers %v, queries %v, want two requests, the second %v", ids, queries, want)
	}
}

// U-28: a comma inside a link's target belongs to the URL; links are split only outside `<...>`.
func TestLinkTargetWithACommaIsReadWhole(t *testing.T) {
	ids, queries := pageTransfers(t, func(serverURL string) string {
		return "<" + serverURL + `/transfers?ids=1,2&page=2>; rel="next"`
	})
	requireSecondPage(t, ids, queries, url.Values{"ids": {"1,2"}, "page": {"2"}})
}

// U-28: the first rel="next" link wins, as in TypeScript.
func TestLinkFirstNextWins(t *testing.T) {
	ids, queries := pageTransfers(t, func(serverURL string) string {
		return "<" + serverURL + `/transfers?page=1>; rel="prev", <` + serverURL + `/transfers?page=2>; rel=next, <` + serverURL + `/transfers?page=9>; rel="next"`
	})
	requireSecondPage(t, ids, queries, url.Values{"page": {"2"}})
}

// U-28: rel is a space-separated list matched by whole token (RFC 8288 §3.3), so rel=nextfoo is not
// next and rel="prev next" is.
func TestLinkRelIsMatchedAsAWholeToken(t *testing.T) {
	ids, queries := pageTransfers(t, func(serverURL string) string {
		return "<" + serverURL + `/transfers?page=9>; rel=nextfoo, <` + serverURL + `/transfers?page=2>; rel="prev next"`
	})
	requireSecondPage(t, ids, queries, url.Values{"page": {"2"}})
}

// U-28: a link whose only rel token merely starts with next ends the list after the first page.
func TestLinkRelPrefixIsNotNext(t *testing.T) {
	ids, queries := pageTransfers(t, func(serverURL string) string {
		return "<" + serverURL + `/transfers?page=2>; rel="nextfoo"`
	})
	if len(queries) != 1 || len(ids) != 1 {
		t.Fatalf("transfers %v, queries %v, want one request", ids, queries)
	}
}

// U-28: a value not in the Link form is the next URL itself, as in TypeScript.
func TestLinkBareValueIsTheURL(t *testing.T) {
	ids, queries := pageTransfers(t, func(serverURL string) string {
		return serverURL + "/transfers?page=2"
	})
	requireSecondPage(t, ids, queries, url.Values{"page": {"2"}})
}

// A Link with no rel="next" ends the list after the first page.
func TestLinkWithoutNextStops(t *testing.T) {
	ids, queries := pageTransfers(t, func(serverURL string) string {
		return "<" + serverURL + `/transfers?page=2>; rel="prev"`
	})
	if len(queries) != 1 || len(ids) != 1 {
		t.Fatalf("transfers %v, queries %v, want one request", ids, queries)
	}
}

// A next URL with no query (a cursor in its path) has no pair to apply, so the
// list ends rather than sending the same request again (UNCONFIRMED, ruling R43).
func TestLinkWithoutQueryStops(t *testing.T) {
	ids, queries := pageTransfers(t, func(serverURL string) string {
		return "<" + serverURL + `/transfers/page-2>; rel="next"`
	})
	if len(queries) != 1 || len(ids) != 1 {
		t.Fatalf("transfers %v, queries %v, want one request", ids, queries)
	}
}
