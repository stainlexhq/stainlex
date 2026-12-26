package requestflag

import (
	"encoding/json"
	"errors"
	"regexp"
	"strings"

	"github.com/goccy/go-yaml"
	"github.com/goccy/go-yaml/ast"
	"github.com/goccy/go-yaml/parser"
	"github.com/goccy/go-yaml/token"
)

// ErrManyDocuments says that YAML holds more than one document.
var ErrManyDocuments = errors.New("more than one YAML document is given")

// DecodeYAML decodes one document of YAML, which JSON is a part of, into target. Empty YAML leaves target
// as it is. A number JSON can write keeps the digits it is written with: a whole number of 64 bits is decoded as
// an integer, and any other as a json.Number. A number only YAML can write, such as `.5`, `0x1F` or `.inf`, is
// decoded as the YAML library reads it, but a whole one of more than 64 bits is a json.Number too.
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

// Visit restores the values one node holds. A value with a tag is left as it is, but for
// a number `!!str` makes text.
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
	case *ast.TagNode:
		holder.Value = restoreText(holder)
	}
	return r
}

// restoreText returns the value of a tag, with the text a number is written as when the tag is `!!str`. The YAML
// library would write the number anew, `1.10` as `1.1`.
func restoreText(tag *ast.TagNode) ast.Node {
	if tag.Start.Value != string(token.StringTag) {
		return tag.Value
	}
	switch number := tag.Value.(type) {
	case *ast.FloatNode:
		return &ast.StringNode{BaseNode: number.BaseNode, Token: number.Token, Value: number.Token.Value}
	case *ast.IntegerNode:
		return &ast.StringNode{BaseNode: number.BaseNode, Token: number.Token, Value: number.Token.Value}
	}
	return tag.Value
}

// bigWholeNumber matches a whole number in YAML's own spelling, which may have a `+` or `_`.
var bigWholeNumber = regexp.MustCompile(`^[-+]?[1-9][0-9_]*$`)

// restoreNumber returns a node that holds a number with all its digits for an unquoted number, else the node
// itself.
func restoreNumber(node ast.Node) ast.Node {
	switch scalar := node.(type) {
	case *ast.FloatNode:
		if jsonNumber.MatchString(scalar.Token.Value) {
			return toNumberNode(scalar.BaseNode, scalar.Token, scalar.Token.Value)
		}
	case *ast.IntegerNode:
		// Any other whole number that JSON can write has the same digits as the decoded one.
		if scalar.Token.Value == "-0" {
			return toNumberNode(scalar.BaseNode, scalar.Token, scalar.Token.Value)
		}
	case *ast.StringNode:
		if scalar.Token.Type != token.StringType {
			return node
		}
		if jsonNumber.MatchString(scalar.Value) {
			return toNumberNode(scalar.BaseNode, scalar.Token, scalar.Value)
		}
		if bigWholeNumber.MatchString(scalar.Value) {
			digits := strings.ReplaceAll(strings.TrimPrefix(scalar.Value, "+"), "_", "")
			return toNumberNode(scalar.BaseNode, scalar.Token, digits)
		}
	}
	return node
}

// toNumberNode returns a node that decodes to a json.Number.
func toNumberNode(base *ast.BaseNode, source *token.Token, text string) ast.Node {
	return &ast.IntegerNode{BaseNode: base, Token: source, Value: json.Number(text)}
}
