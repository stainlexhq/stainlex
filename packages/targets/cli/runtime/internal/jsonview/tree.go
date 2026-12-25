package jsonview

import (
	"slices"
	"strconv"
	"strings"

	"github.com/tidwall/gjson"
)

// maxLoaded is how many children one key press reads of a value that has more.
const maxLoaded = 100_000

// entry is one child of a value: an element of an array, or a property of an object, whose key is written as
// in the JSON.
type entry struct {
	key string
	raw string
}

// node is one value of the tree. Its children are read as they are needed, so opening a large document costs
// no more than what is shown of it.
type node struct {
	parent   *node
	index    int    // its place among its parent's children
	key      string // its key as written in the JSON, or empty in an array
	raw      string // its JSON
	children []*node
	at       int  // where in its JSON the last child that was read ends
	isRead   bool // whether every child is read
	isOpen   bool

	isContainer bool // whether it has children
	isRemote    bool // whether it is a list, whose items are fetched
}

// newNode returns the node of a value.
func newNode(parent *node, index int, child entry) *node {
	raw := strings.TrimSpace(child.raw)
	if raw == "" {
		raw = "null"
	}
	isContainer := isContainerAt(raw, 0)
	return &node{parent: parent, index: index, key: child.key, raw: raw, isContainer: isContainer, isRead: !isContainer}
}

// newList returns the open node of a list, before any of its items are fetched.
func newList() *node {
	return &node{raw: "[]", isOpen: true, isContainer: true, isRemote: true}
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
	// The first child comes after the bracket.
	key, start, hasMore := readStart(n.raw, max(n.at, 1), n.raw[0] == '{')
	if !hasMore {
		n.isRead = true
		return
	}
	n.at = skipValue(n.raw, start)
	n.children = append(n.children, newNode(n, len(n.children), entry{key: key, raw: n.raw[start:n.at]}))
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

// place returns the document a node is in, which is an item of a list or the root of the tree, and the way there
// from it, by index.
func (n *node) place() (document *node, way []int) {
	way = []int{}
	document = n
	for ; document.parent != nil && !document.parent.isRemote; document = document.parent {
		way = append(way, document.index)
	}
	slices.Reverse(way)
	return document, way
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
