package jsonview

import (
	"iter"
	"strconv"
	"strings"

	"github.com/tidwall/gjson"
)

// maxLoaded is how many children one key press reads of a value that has more.
const maxLoaded = 100_000

// maxSearchDepth is how many levels deep a search goes.
const maxSearchDepth = 1_000

// entry is one child of a value: an element of an array, or a property of an object, whose key is written as
// in the JSON.
type entry struct {
	key string
	raw string
	err error // what ended a list, in place of an item
}

// node is one value of the tree. Its children are read as they are needed, so opening a large document costs
// no more than what is shown of it.
type node struct {
	parent   *node
	index    int    // its place among its parent's children
	key      string // its key as written in the JSON, or empty in an array
	raw      string // its JSON
	children []*node
	isOpen   bool

	next     func() (entry, bool) // reads the next child, or nil before any is read
	stop     func()               // ends the reading
	isRead   bool                 // whether every child is read
	isRemote bool                 // whether reading a child may send a request
}

// newNode returns the node of a value.
func newNode(parent *node, index int, child entry) *node {
	raw := strings.TrimSpace(child.raw)
	if raw == "" {
		raw = "null"
	}
	return &node{parent: parent, index: index, key: child.key, raw: raw}
}

// newList returns the open node of a list whose items are fetched as they are needed.
func newList(items iter.Seq2[gjson.Result, error]) *node {
	list := &node{raw: "[]", isOpen: true, isRemote: true}
	list.next, list.stop = iter.Pull(func(yield func(entry) bool) {
		for item, err := range items {
			if !yield(entry{raw: item.Raw, err: err}) {
				return
			}
		}
	})
	return list
}

// isContainer tells whether the value has children.
func (n *node) isContainer() bool {
	return n.isRemote || (n.raw[0] == '{' || n.raw[0] == '[') && !isEmptyContainer(n.raw)
}

// child returns the child at an index, reading up to it, or nil when there is none. A list has only the
// children fetched so far.
func (n *node) child(index int) *node {
	for len(n.children) <= index && !n.isRead && !n.isRemote {
		n.readChild()
	}
	if index < len(n.children) {
		return n.children[index]
	}
	return nil
}

// readChild reads the next child, and sets isRead at the end.
func (n *node) readChild() {
	if n.next == nil {
		value := gjson.Parse(n.raw)
		n.next, n.stop = iter.Pull(func(yield func(entry) bool) {
			value.ForEach(func(key, element gjson.Result) bool {
				return yield(entry{key: key.Raw, raw: element.Raw})
			})
		})
	}
	if child, hasMore := n.next(); hasMore {
		n.children = append(n.children, newNode(n, len(n.children), child))
	} else {
		n.isRead = true
	}
}

// close ends every reading that is not over in the tree.
func (n *node) close() {
	if n.stop != nil {
		n.stop()
	}
	for _, child := range n.children {
		child.close()
	}
}

// following returns the row under a node, or nil at the end.
func (n *node) following() *node {
	if n.isOpen {
		if first := n.child(0); first != nil {
			return first
		}
	}
	for current := n; current.parent != nil; current = current.parent {
		if sibling := current.parent.child(current.index + 1); sibling != nil {
			return sibling
		}
	}
	return nil
}

// preceding returns the row above a node, or nil at the start.
func (n *node) preceding() *node {
	if n.parent == nil {
		return nil
	}
	if n.index > 0 {
		return n.parent.children[n.index-1].lastRow()
	}
	if n.parent.isRemote {
		return nil
	}
	return n.parent
}

// lastRow returns the last row of what is shown of a node, reading at most maxLoaded children more.
func (n *node) lastRow() *node {
	current := n
	for current.isOpen {
		current.child(len(current.children) + maxLoaded - 1)
		if len(current.children) == 0 {
			break
		}
		current = current.children[len(current.children)-1]
	}
	return current
}

// matches tells whether a node's key or text contains what is searched for, as it is shown.
func (n *node) matches(wanted string) bool {
	return containsFold(n.key, wanted) || !n.isContainer() && containsFold(n.raw, wanted)
}

// search returns the first node after this one, in the order of the document, that matches.
func (n *node) search(wanted string) *node {
	if found := n.searchBelow(wanted, 0, 0); found != nil {
		return found
	}
	for current := n; current.parent != nil; current = current.parent {
		if found := current.parent.searchBelow(wanted, current.index+1, 0); found != nil {
			return found
		}
	}
	return nil
}

// searchBelow returns the first node under this one that matches, from the child at an index.
func (n *node) searchBelow(wanted string, index int, depth int) *node {
	// Most values are ruled out by their text, without reading their children.
	if !n.isContainer() || depth > maxSearchDepth || !n.isRemote && !containsFold(n.raw, wanted) {
		return nil
	}
	for child := n.child(index); child != nil; child = n.child(child.index + 1) {
		if child.matches(wanted) {
			return child
		}
		if found := child.searchBelow(wanted, 0, depth+1); found != nil {
			return found
		}
	}
	return nil
}

// depth returns how many levels a node is indented.
func (n *node) depth() int {
	depth := 0
	for parent := n.parent; parent != nil && !parent.isRemote; parent = parent.parent {
		depth++
	}
	return depth
}

// path returns the GJSON path of a node, which --transform takes. In a list it starts at the item, as
// --transform does.
func (n *node) path() string {
	var parts []string
	for current := n; current.parent != nil && !current.parent.isRemote; current = current.parent {
		part := strconv.Itoa(current.index)
		if current.key != "" {
			part = gjson.Escape(gjson.Parse(current.key).String())
		}
		parts = append(parts, part)
	}
	var path strings.Builder
	for index := len(parts) - 1; index >= 0; index-- {
		path.WriteString(parts[index])
		if index > 0 {
			path.WriteByte('.')
		}
	}
	return path.String()
}
