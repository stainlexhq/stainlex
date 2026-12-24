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

// F13 offset with no total: the next offset is the request's offset plus the items received, and
// only an empty page ends the list: 5 albums in pages of 2 take 4 requests, the last (offset 5) empty.
func TestOffsetPagingWithNoTotalStopsOnAnEmptyPage(t *testing.T) {
	queries := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		queries = append(queries, r.URL.RawQuery)
		offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
		limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		items := ""
		for index := offset; index < offset+limit && index < 5; index++ {
			if items != "" {
				items += ","
			}
			items += fmt.Sprintf(`{"id":"a%d"}`, index+1)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(fmt.Sprintf(`{"items":[%s]}`, items)))
	}))
	defer server.Close()
	client := offco.NewClient(option.WithBaseURL(server.URL), option.WithMaxRetries(0))

	ids := []string{}
	pager := client.Albums.ListAutoPaging(context.Background(), offco.AlbumListParams{Limit: offco.Int(2)})
	for pager.Next() {
		ids = append(ids, pager.Current().ID)
	}
	want := []string{"limit=2", "limit=2&offset=2", "limit=2&offset=4", "limit=2&offset=5"}
	if err := pager.Err(); err != nil || fmt.Sprint(ids) != "[a1 a2 a3 a4 a5]" || fmt.Sprint(queries) != fmt.Sprint(want) {
		t.Fatalf("albums %v %v %v", ids, queries, err)
	}
}
