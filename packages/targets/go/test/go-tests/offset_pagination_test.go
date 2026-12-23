package offco_test

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"example.invalid/offco-go"
	"example.invalid/offco-go/option"
)

// newAlbumServer answers GET /albums with the albums from the request's offset, as many as its
// limit, stating total; every album from emptyFrom on is missing, so that page is empty. It records
// each request's query.
func newAlbumServer(t *testing.T, total int, emptyFrom int, queries *[]string) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		*queries = append(*queries, r.URL.RawQuery)
		offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
		limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		items := ""
		for index := offset; index < offset+limit && index < total && index < emptyFrom; index++ {
			if items != "" {
				items += ","
			}
			items += fmt.Sprintf(`{"id":"a%d"}`, index+1)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(fmt.Sprintf(`{"items":[%s],"total":%d}`, items, total)))
	}))
}

// F13 offset: the next offset is the request's offset plus the items received, and the stated
// total ends the list: 5 albums in pages of 2 take 3 requests, the first with no offset.
func TestOffsetPagingStopsOnTheTotal(t *testing.T) {
	queries := []string{}
	server := newAlbumServer(t, 5, 5, &queries)
	defer server.Close()
	client := offco.NewClient(option.WithBaseURL(server.URL), option.WithMaxRetries(0))
	ctx := context.Background()

	ids := []string{}
	pager := client.Albums.ListAutoPaging(ctx, offco.AlbumListParams{Limit: offco.Int(2)})
	for pager.Next() {
		ids = append(ids, pager.Current().ID)
	}
	want := []string{"limit=2", "limit=2&offset=2", "limit=2&offset=4"}
	if err := pager.Err(); err != nil || fmt.Sprint(ids) != "[a1 a2 a3 a4 a5]" || fmt.Sprint(queries) != fmt.Sprint(want) {
		t.Fatalf("albums %v %v %v", ids, queries, err)
	}

	page, err := client.Albums.List(ctx, offco.AlbumListParams{Limit: offco.Int(2), Offset: offco.Int(4)})
	if err != nil || len(page.Items) != 1 || page.Total != 5 {
		t.Fatalf("last page %v %v", page, err)
	}
	if next, err := page.GetNextPage(); next != nil || err != nil {
		t.Fatalf("the page that reaches the total has no next page, got %v %v", next, err)
	}
}

// F13 offset: an empty page ends the list even when the stated total is not reached.
func TestOffsetPagingStopsOnAnEmptyPage(t *testing.T) {
	queries := []string{}
	server := newAlbumServer(t, 10, 2, &queries)
	defer server.Close()
	client := offco.NewClient(option.WithBaseURL(server.URL), option.WithMaxRetries(0))

	ids := []string{}
	pager := client.Albums.ListAutoPaging(context.Background(), offco.AlbumListParams{Limit: offco.Int(2)})
	for pager.Next() {
		ids = append(ids, pager.Current().ID)
	}
	if err := pager.Err(); err != nil || fmt.Sprint(ids) != "[a1 a2]" || len(queries) != 2 {
		t.Fatalf("albums %v %v %v", ids, queries, err)
	}
}
