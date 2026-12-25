package jsonview

import (
	"fmt"
	"sync/atomic"
	"time"
)

const (
	// maxSearchDepth is how many levels deep a search goes.
	maxSearchDepth = 1_000
	// searchHold is how long keys wait for a search, so that those typed ahead start from what it finds.
	searchHold = 200 * time.Millisecond
	// stopInterval is how many values a search reads before it looks whether it was stopped.
	stopInterval = 4_096
)

// searching is a search on its way. It runs beside the explorer, which goes on answering keys.
type searching struct {
	start     time.Time
	isStopped atomic.Bool
}

// step is one level of the way from a document to a value in it.
type step struct {
	index int    // the value's place among its parent's children
	key   string // its key as written in the JSON, or empty in an array
	start int    // where it is in the document's text
	end   int
}

// match is a value that has what is searched for.
type match struct {
	document  *node  // the value of the tree it is in, or nil when nothing was found
	steps     []step // the way from there, empty when it is the document itself
	isWrapped bool   // whether the search went on from the start to find it
	isCut     bool   // whether the search left out values that are too deep
}

// find starts to look for the next match of the search, from the start again after the last one.
func (m *explorer) find() {
	if m.search == "" || m.cursor == nil {
		return
	}
	documents, current, wanted := []*node{m.root}, 0, m.search
	document, after := m.cursor.place()
	if m.root.isRemote {
		documents, current = m.root.children, document.index
	}
	m.message = fmt.Sprintf("searching for %q, esc stops", wanted)
	m.searching = &searching{start: time.Now()}
	m.beside(func(isStopped func() bool) func() {
		found := findNext(documents, current, after, wanted, isStopped)
		return func() { m.goTo(found) }
	})
}

// beside does a part of the search beside the explorer. What the part returns is then called, unless the search
// was stopped.
func (m *explorer) beside(part func(isStopped func() bool) func()) {
	running := m.searching
	m.waiting = func(deliver func(func())) {
		done := part(running.isStopped.Load)
		deliver(func() {
			if m.searching == running {
				done()
			}
		})
	}
}

// stopSearch ends a search on its way, if there is one.
func (m *explorer) stopSearch() (wasSearching bool) {
	if m.searching == nil {
		return false
	}
	m.searching.isStopped.Store(true)
	m.searching, m.waiting = nil, nil
	return true
}

// goTo selects a match. The values on the way there that the tree does not have yet are read beside the explorer.
func (m *explorer) goTo(found match) {
	target, start, steps := found.document, 0, found.steps
	for target != nil && len(steps) > 0 && steps[0].index < len(target.children) {
		target, start, steps = target.children[steps[0].index], steps[0].start, steps[1:]
	}
	if len(steps) > 0 {
		m.readWay(found, target, start, steps)
		return
	}

	wanted := m.search
	m.searching, m.message = nil, ""
	switch {
	case target == nil && found.isCut:
		m.message = fmt.Sprintf("%q is not in the first %d levels, where a search ends", wanted, maxSearchDepth)
	case target == nil && m.root.isRemote && !m.root.isRead:
		m.message = fmt.Sprintf("%q is not in the %d items fetched so far", wanted, len(m.root.children))
	case target == nil:
		m.message = fmt.Sprintf("%q is not here", wanted)
	default:
		if found.isWrapped {
			m.message = "search went on from the start"
		}
		m.show(target)
	}
}

// show selects a value of the tree, and opens those around it.
func (m *explorer) show(target *node) {
	for parent := target.parent; parent != nil; parent = parent.parent {
		parent.isOpen = true
	}
	m.cursor = target
	m.follow(m.height / 2)
}

// readWay reads the children of a value up to a step, and theirs up to the step after it, and goes on to the match.
func (m *explorer) readWay(found match, parent *node, parentStart int, steps []step) {
	text, count, at := found.document.raw, len(parent.children), parent.at
	m.beside(func(isStopped func() bool) func() {
		children, end := readSteps(text, parent, parentStart, count, at, steps, isStopped)
		return func() {
			if len(parent.children) != count {
				// A new size of the screen read more of them meanwhile.
				m.goTo(found)
				return
			}
			parent.children, parent.at = append(parent.children, children...), end
			m.goTo(found)
		}
	})
}

// readSteps reads the children of a value from an index up to the first step, those of that one up to the second,
// and so on. at is where to go on in the parent's text, and end where that was done to.
func readSteps(
	text string, parent *node, parentStart int, count int, at int, steps []step, isStopped func() bool,
) (children []*node, end int) {
	for depth, target := range steps {
		var siblings []*node
		isObject := text[parentStart] == '{'
		place := parentStart + max(at, 1)
		for index := count; index < target.index; index++ {
			if index%stopInterval == 0 && isStopped() {
				return nil, 0
			}
			key, start, _ := readStart(text, place, isObject)
			place = skipValue(text, start)
			siblings = append(siblings, newNode(parent, index, entry{key: key, raw: text[start:place]}))
		}
		next := newNode(parent, target.index, entry{key: target.key, raw: text[target.start:target.end]})
		siblings = append(siblings, next)
		if depth == 0 {
			children, end = siblings, target.end-parentStart
		} else {
			parent.children, parent.at = siblings, target.end-parentStart
		}
		parent, parentStart, count, at = next, target.start, 0, 0
	}
	return children, end
}

// findNext returns the first match after a place in one of several documents, or from the start again.
func findNext(documents []*node, current int, after []int, wanted string, isStopped func() bool) match {
	first, next, isCut := findIn(documents[current], after, wanted, isStopped)
	if next != nil {
		return match{document: documents[current], steps: next.steps}
	}
	for offset := 1; offset < len(documents) && !isStopped(); offset++ {
		index := (current + offset) % len(documents)
		found, _, isAlsoCut := findIn(documents[index], nil, wanted, isStopped)
		if found != nil {
			return match{document: documents[index], steps: found.steps, isWrapped: index < current}
		}
		isCut = isCut || isAlsoCut
	}
	if first != nil {
		return match{document: documents[current], steps: first.steps, isWrapped: true}
	}
	return match{isCut: isCut}
}

// findIn returns the first match in a document, and the first one after a place in it, if there is a place.
func findIn(document *node, after []int, wanted string, isStopped func() bool) (first *match, next *match, isCut bool) {
	// Most documents are ruled out by their text.
	if !containsFold(document.raw, wanted) {
		return nil, nil, false
	}
	if !document.isContainer {
		return &match{}, nil, false
	}
	search := finder{text: document.raw, wanted: wanted, after: after, isPast: after == nil}
	search.run(isStopped)
	return search.first, search.next, search.isCut
}

// finder looks for matches in a document. It reads the text once, from its start to the end of what is around the
// match.
type finder struct {
	text   string
	wanted string
	around []container // the containers around the place it is at, from the document itself
	after  []int       // the way to a value, by index
	passed int         // how many steps of that way are around the place it is at
	isPast bool        // whether that value is behind
	first  *match      // the first match
	next   *match      // the first match after that value
	isCut  bool        // whether something was too deep
}

// container is an object or array that a finder is in.
type container struct {
	step
	isObject bool
	count    int // how many of its children were read
}

// run looks for the matches.
func (f *finder) run(isStopped func() bool) {
	f.around = append(f.around, container{isObject: f.text[0] == '{'})
	at := 1
	for count := 1; len(f.around) > 0 && (f.next == nil || f.next.steps[0].end == 0); count++ {
		if count%stopInterval == 0 && isStopped() {
			return
		}
		inside := &f.around[len(f.around)-1]
		key, start, hasMore := readStart(f.text, at, inside.isObject)
		if !hasMore {
			at = min(start+1, len(f.text))
			f.leave(at)
			continue
		}
		child := step{index: inside.count, key: key, start: start}
		inside.count++
		at = f.visit(child)
	}
}

// visit looks at a value, and returns where to go on: in it, or after it.
func (f *finder) visit(child step) int {
	f.pass(child.index)
	isContainer := isContainerAt(f.text, child.start)
	isEntered := isContainer && len(f.around) <= maxSearchDepth
	if !isEntered {
		child.end = skipValue(f.text, child.start)
	}
	if containsFold(child.key, f.wanted) || !isContainer && containsFold(f.text[child.start:child.end], f.wanted) {
		f.keep(child)
	}
	if isEntered {
		f.around = append(f.around, container{step: child, isObject: f.text[child.start] == '{'})
		return child.start + 1
	}
	f.isCut = f.isCut || isContainer
	return child.end
}

// pass follows the way to the value that the next match comes after.
func (f *finder) pass(index int) {
	depth := len(f.around) - 1
	switch {
	case f.isPast || depth > f.passed:
	case depth < f.passed || depth == len(f.after) || index > f.after[depth]:
		f.isPast = true
	case index == f.after[depth]:
		f.passed++
	}
}

// keep keeps a match, if it is one of the two that are looked for.
func (f *finder) keep(child step) {
	if f.first != nil && (!f.isPast || f.next != nil) {
		return
	}
	found := &match{}
	for _, outer := range f.around[1:] {
		found.steps = append(found.steps, outer.step)
	}
	found.steps = append(found.steps, child)
	if f.first == nil {
		f.first = found
	}
	if f.isPast && f.next == nil {
		f.next = found
	}
}

// leave ends the innermost container, and tells the matches in it where that is.
func (f *finder) leave(end int) {
	last := len(f.around) - 1
	for _, found := range []*match{f.first, f.next} {
		if last > 0 && found != nil && len(found.steps) >= last && found.steps[last-1].start == f.around[last].start {
			found.steps[last-1].end = end
		}
	}
	f.around = f.around[:last]
}
