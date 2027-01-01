package main

import (
	"bytes"
	"go/ast"
	"go/printer"
	"go/token"
	"regexp"
	"strconv"
	"strings"
)

var printConfig = printer.Config{Mode: printer.RawFormat, Tabwidth: 8}

var newlineRun = regexp.MustCompile(`[ \t]*\n[ \t]*`)

// maxAliasDepth bounds the chase of a named type to its underlying type, against a cycle.
const maxAliasDepth = 8

// typeText prints a type as one line, the empty interface as `any`: `interface{}` is the same type
// by its older name, so a caller sees no change between the two.
func typeText(fset *token.FileSet, node ast.Node) string {
	return strings.ReplaceAll(exprText(fset, node), "interface{}", "any")
}

// exprText prints an expression or type as one line: a line break inside it (an anonymous struct
// or interface) becomes `; `.
func exprText(fset *token.FileSet, node ast.Node) string {
	if lit, isLiteral := node.(*ast.BasicLit); isLiteral {
		return lit.Value
	}
	var buf bytes.Buffer
	if err := printConfig.Fprint(&buf, fset, node); err != nil {
		fail("", 0, "cannot print a declaration: "+err.Error())
	}
	text := newlineRun.ReplaceAllString(buf.String(), "; ")
	text = strings.ReplaceAll(text, "{; ", "{ ")
	return strings.ReplaceAll(text, "; }", " }")
}

// typeParametersText writes `[T any, U comparable] ` (with its trailing space), or "" for none.
func typeParametersText(fset *token.FileSet, list *ast.FieldList) string {
	if list == nil || len(list.List) == 0 {
		return ""
	}
	parts := make([]string, 0, len(list.List))
	for _, field := range list.List {
		names := make([]string, 0, len(field.Names))
		for _, name := range field.Names {
			names = append(names, name.Name)
		}
		parts = append(parts, strings.Join(names, ", ")+" "+typeText(fset, field.Type))
	}
	return "[" + strings.Join(parts, ", ") + "] "
}

// fieldTypes lists the type of every entry of a parameter or result list, a type repeated for
// each name it covers, so names (which Go callers never write) are left out.
func fieldTypes(fset *token.FileSet, list *ast.FieldList) []string {
	if list == nil {
		return nil
	}
	var texts []string
	for _, field := range list.List {
		count := max(len(field.Names), 1)
		for range count {
			texts = append(texts, typeText(fset, field.Type))
		}
	}
	return texts
}

// resultsText writes a callable's result types as one text: "" for none, `T` for one, `(T, error)`
// for several.
func resultsText(fset *token.FileSet, signature *ast.FuncType) string {
	results := fieldTypes(fset, signature.Results)
	switch len(results) {
	case 0:
		return ""
	case 1:
		return results[0]
	default:
		return "(" + strings.Join(results, ", ") + ")"
	}
}

// signatureText writes a callable's type without parameter names: `func(int, ...string) (R, error)`.
func signatureText(fset *token.FileSet, signature *ast.FuncType) string {
	text := "func(" + strings.Join(fieldTypes(fset, signature.Params), ", ") + ")"
	if results := resultsText(fset, signature); results != "" {
		return text + " " + results
	}
	return text
}

// parametersOf lists a callable's parameters in order. A parameter with no name, or `_`, is
// `arg<index>`. A variadic parameter is `rest` and optional, because a caller may pass none, and its
// type text is its element type.
func parametersOf(fset *token.FileSet, signature *ast.FuncType) []parameter {
	parameters := []parameter{}
	if signature.Params == nil {
		return parameters
	}
	for _, field := range signature.Params.List {
		ellipsis, isVariadic := field.Type.(*ast.Ellipsis)
		passing, text := "positional", typeText(fset, field.Type)
		if isVariadic {
			passing, text = "rest", typeText(fset, ellipsis.Elt)
		}
		count := max(len(field.Names), 1)
		for index := range count {
			name := "_"
			if len(field.Names) > 0 {
				name = field.Names[index].Name
			}
			if name == "_" {
				name = "arg" + strconv.Itoa(len(parameters))
			}
			parameters = append(parameters, parameter{IsOptional: isVariadic, Name: name, Passing: passing, TypeText: text})
		}
	}
	return parameters
}

// isNilable says whether a value of the type can be nil, read from the syntax and from the named
// types of the package: pointers, slices, maps, channels, functions, interfaces, `any` and `error`.
// A type from another package is not followed, so it reads as not nil-able.
func isNilable(expr ast.Expr, named map[string]ast.Expr, depth int) bool {
	switch typed := expr.(type) {
	case *ast.StarExpr, *ast.MapType, *ast.ChanType, *ast.FuncType, *ast.InterfaceType:
		return true
	case *ast.ArrayType:
		return typed.Len == nil
	case *ast.ParenExpr:
		return isNilable(typed.X, named, depth)
	case *ast.IndexExpr:
		return isNilable(typed.X, named, depth)
	case *ast.IndexListExpr:
		return isNilable(typed.X, named, depth)
	case *ast.Ident:
		if typed.Name == "any" || typed.Name == "error" {
			return true
		}
		underlying, isNamed := named[typed.Name]
		return isNamed && depth < maxAliasDepth && isNilable(underlying, named, depth+1)
	}
	return false
}
