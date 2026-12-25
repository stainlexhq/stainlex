package requestflag

import (
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"strings"

	"github.com/goccy/go-yaml"
	"github.com/goccy/go-yaml/ast"
	"github.com/goccy/go-yaml/parser"
	"github.com/goccy/go-yaml/token"
)

// ErrManyDocuments says that YAML holds more than one document.
var ErrManyDocuments = errors.New("more than one YAML document is given")

// DecodeYAML decodes one document of YAML, which JSON is a part of, into target. Empty YAML leaves target
// as it is. The YAML library reads two kinds of number as text; here they stay numbers. A whole number of
// more than 64 bits is decoded as a json.Number, with all its digits, and one such as `1e5` as a float64.
// Hexadecimal digits of more than 64 bits stay text, as they are most often a hash or an address.
func DecodeYAML(content []byte, target any) error {
	file, err := parser.ParseBytes(content, 0)
	if err != nil {
		return err
	}
	var documents []ast.Node
	for _, document := range file.Docs {
		if document.Body == nil || document.Body.Type() == ast.DirectiveType {
			continue
		}
		if len(documents) == 0 || document.Body.Type() != ast.NullType {
			documents = append(documents, document.Body)
		}
	}
	if len(documents) == 0 {
		return nil
	}
	if len(documents) > 1 {
		return ErrManyDocuments
	}
	document := restoreNumber(documents[0])
	ast.Walk(numberRestorer{}, document)
	return yaml.NodeToValue(document, target)
}

// numberRestorer restores the numbers among the values of the objects and lists it visits.
type numberRestorer struct{}

// Visit restores the values one node holds. A value with a tag, such as `!!str`, is left as it is.
func (r numberRestorer) Visit(node ast.Node) ast.Visitor {
	switch holder := node.(type) {
	case *ast.MappingValueNode:
		holder.Value = restoreNumber(holder.Value)
	case *ast.SequenceNode:
		for index, element := range holder.Values {
			holder.Values[index] = restoreNumber(element)
		}
	case *ast.AnchorNode:
		holder.Value = restoreNumber(holder.Value)
	}
	return r
}

var (
	wholeNumber    = regexp.MustCompile(`^[-+]?[1-9][0-9_]*$`)
	exponentNumber = regexp.MustCompile(`^[-+]?[0-9]+[eE][-+]?[0-9]+$`)
)

// restoreNumber returns a number node for a text node that is an unquoted number, else the node itself.
func restoreNumber(node ast.Node) ast.Node {
	text, isText := node.(*ast.StringNode)
	if !isText || text.Token.Type != token.StringType {
		return node
	}
	var number any
	if wholeNumber.MatchString(text.Value) {
		number = json.Number(strings.ReplaceAll(strings.TrimPrefix(text.Value, "+"), "_", ""))
	} else if exponentNumber.MatchString(text.Value) {
		float, err := strconv.ParseFloat(text.Value, 64)
		if err != nil {
			return node
		}
		number = float
	} else {
		return node
	}
	return &ast.IntegerNode{BaseNode: text.BaseNode, Token: text.Token, Value: number}
}
