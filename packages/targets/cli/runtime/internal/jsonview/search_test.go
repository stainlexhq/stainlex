package jsonview

import (
	"math/rand"
	"slices"
	"strings"
	"testing"

	"github.com/tidwall/gjson"
)

func TestSearchDepth(t *testing.T) {
	nest := func(levels int) string {
		return strings.Repeat("[", levels) + `"needle"` + strings.Repeat("]", levels)
	}
	model := search(t, open(t, nest(maxSearchDepth), 200, 12), "needle")
	if model.cursor.raw != `"needle"` {
		t.Errorf("got %q", status(model))
	}
	model = search(t, open(t, nest(maxSearchDepth+100), 200, 12), "needle")
	if got := status(model); !strings.HasPrefix(got, `"needle" is not in the first 1000 levels`) {
		t.Errorf("got %q", got)
	}
	model = search(t, open(t, nest(maxSearchDepth+100), 200, 12), "other")
	if got := status(model); !strings.HasPrefix(got, `"other" is not here`) {
		t.Errorf("got %q", got)
	}
}

// randomJSON returns a small value, with odd spacing.
func randomJSON(random *rand.Rand, depth int) string {
	space := func() string { return []string{"", " ", "\n\t"}[random.Intn(3)] }
	kind := random.Intn(5)
	if depth == 0 {
		kind = random.Intn(3)
	}
	var parts []string
	switch kind {
	case 0:
		return []string{"1", "-2.5e3", "true", "null"}[random.Intn(4)]
	case 1, 2:
		return []string{`"a"`, `"B\""`, `""`, `"a]}\\"`, `",:"`}[random.Intn(5)]
	case 3:
		for range random.Intn(4) {
			parts = append(parts, space()+randomJSON(random, depth-1)+space())
		}
		return "[" + strings.Join(parts, ",") + space() + "]"
	}
	for range random.Intn(4) {
		key := []string{`"a"`, `"b\"a"`, `"{"`, `""`}[random.Intn(4)]
		parts = append(parts, space()+key+space()+":"+space()+randomJSON(random, depth-1)+space())
	}
	return "{" + strings.Join(parts, ",") + space() + "}"
}

// listNodes returns every value under one, in the order of the document, as gjson reads them.
func listNodes(value gjson.Result, parent *node) []*node {
	var nodes []*node
	if !value.IsObject() && !value.IsArray() {
		return nil
	}
	index := 0
	value.ForEach(func(key, element gjson.Result) bool {
		child := newNode(parent, index, entry{key: key.Raw, raw: element.Raw})
		nodes = append(append(nodes, child), listNodes(element, child)...)
		index++
		return true
	})
	return nodes
}

// TestSearchFindsWhatAWalkFinds compares each search with a walk through all values.
func TestSearchFindsWhatAWalkFinds(t *testing.T) {
	random := rand.New(rand.NewSource(1))
	for range 3000 {
		raw := randomJSON(random, 4)
		nodes := listNodes(gjson.Parse(raw), newNode(nil, 0, entry{raw: raw}))
		wanted := []string{"a", "b", `"`, "1", "{", ",", "]"}[random.Intn(7)]
		var ways [][]int
		for _, candidate := range nodes {
			if containsFold(candidate.key, wanted) || !candidate.isContainer && containsFold(candidate.raw, wanted) {
				_, way := candidate.place()
				ways = append(ways, way)
			}
		}
		if len(nodes) == 0 || len(ways) == 0 {
			continue
		}
		model := search(t, open(t, raw, 80, 10), wanted)
		for index := range len(ways) + 2 {
			if _, got := model.cursor.place(); !slices.Equal(got, ways[index%len(ways)]) {
				t.Fatalf("%q in %s: match %d is %v, want %v", wanted, raw, index, got, ways[index%len(ways)])
			}
			model = press(t, model, "n")
		}
	}
}

// TestSearchInItems goes from item to item, and from the last match to the first.
func TestSearchInItems(t *testing.T) {
	model := openList(t, func(yield func(gjson.Result, error) bool) {
		for _, item := range []string{`{"a":["x","y"]}`, `"x"`, `[1,{"x":2}]`} {
			if !yield(gjson.Parse(item), nil) {
				return
			}
		}
	})
	model = press(t, model, "down", "down", "down", "/", "x", "enter")
	for _, want := range []string{"1.x", "a.0", "", "1.x"} {
		if got := model.cursor.path(); got != want {
			t.Errorf("got %q, want %q", got, want)
		}
		model = press(t, model, "n")
	}
}

// TestAnyTextIsRead gives the explorer texts that are not JSON.
func TestAnyTextIsRead(t *testing.T) {
	random := rand.New(rand.NewSource(1))
	for range 20_000 {
		raw := []byte{"[{"[random.Intn(2)]}
		for range random.Intn(12) {
			raw = append(raw, "{}[]\",:a\\ \n1"[random.Intn(12)])
		}
		model := press(t, open(t, string(raw), 40, 5), "/", "a", "enter", "n", "home", "down", "enter", "down", "right", "end", "r", "end")
		_ = model.view()
	}
}
