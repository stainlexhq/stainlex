package main

import (
	"go/ast"
	"go/token"
	"reflect"
	"sort"
	"strconv"
	"strings"
)

// reader turns the declarations of one Go package into symbols.
type reader struct {
	fset       *token.FileSet
	out        *collector
	prefix     string
	directory  string
	source     string
	named      map[string]ast.Expr
	interfaces map[string]*ast.InterfaceType
}

// qualify gives the path of a package-level name: the package's dotted directory, then the name.
func (r *reader) qualify(name string) string {
	if r.prefix == "" {
		return name
	}
	return r.prefix + "." + name
}

func (r *reader) emit(sym symbol) { r.out.add(sym, r.source) }

// ownedBy names the declaration a member belongs to: its identity is the package directory (with `/`)
// and the type name, so it holds across two SDKs that declare the type the same way, and its path is
// where the type's members are listed.
func (r *reader) ownedBy(typeName string) *owner {
	declaration := typeName
	if r.directory != "" {
		declaration = r.directory + "." + typeName
	}
	return &owner{Declaration: declaration, Path: r.qualify(typeName)}
}

// callableSymbol builds the symbol of a function or method: one signature, so its return text is set.
func (r *reader) callableSymbol(path string, kind string, signature *ast.FuncType, typeText string) symbol {
	returns := resultsText(r.fset, signature)
	return symbol{
		Kind:           kind,
		Parameters:     parametersOf(r.fset, signature),
		Path:           path,
		ReturnTypeText: &returns,
		TypeText:       typeText,
	}
}

// readDecl reads one top-level declaration of a file.
func (r *reader) readDecl(decl ast.Decl) {
	switch typed := decl.(type) {
	case *ast.FuncDecl:
		r.readFunc(typed)
	case *ast.GenDecl:
		switch typed.Tok {
		case token.TYPE:
			for _, spec := range typed.Specs {
				r.readType(spec.(*ast.TypeSpec))
			}
		case token.CONST, token.VAR:
			r.readValues(typed)
		}
	}
}

// receiverBase finds the type name a method is declared on, and whether the receiver is a pointer.
func receiverBase(expr ast.Expr) (string, bool) {
	isPointer := false
	for {
		switch typed := expr.(type) {
		case *ast.StarExpr:
			isPointer = true
			expr = typed.X
		case *ast.ParenExpr:
			expr = typed.X
		case *ast.IndexExpr:
			expr = typed.X
		case *ast.IndexListExpr:
			expr = typed.X
		case *ast.Ident:
			return typed.Name, isPointer
		default:
			return "", isPointer
		}
	}
}

// readFunc reads an exported function, or an exported method of an exported type. A method of an
// unexported type is not named by any caller, so it is not surface.
func (r *reader) readFunc(decl *ast.FuncDecl) {
	if !decl.Name.IsExported() {
		return
	}
	text := typeParametersText(r.fset, decl.Type.TypeParams) + signatureText(r.fset, decl.Type)
	sym := r.callableSymbol(r.qualify(decl.Name.Name), "function", decl.Type, text)
	if decl.Recv != nil && len(decl.Recv.List) > 0 {
		base, isPointer := receiverBase(decl.Recv.List[0].Type)
		if !ast.IsExported(base) {
			return
		}
		sym.Kind = "method"
		sym.Owner = r.ownedBy(base)
		sym.Path = r.qualify(base) + "#" + decl.Name.Name
		if isPointer {
			sym.TypeText = "(*) " + text
		}
	}
	r.emit(sym)
}

// readType reads an exported type declaration and the members it holds.
func (r *reader) readType(spec *ast.TypeSpec) {
	if !spec.Name.IsExported() {
		return
	}
	sym := symbol{Kind: "typeAlias", Path: r.qualify(spec.Name.Name)}
	text := typeParametersText(r.fset, spec.TypeParams)
	switch body := spec.Type.(type) {
	case *ast.StructType:
		sym.Kind = "class"
		sym.TypeText = text + "struct"
		r.readFields(spec.Name.Name, body)
	case *ast.InterfaceType:
		sym.Kind = "interface"
		sym.TypeText = text + r.interfaceText(body)
		r.readMethods(spec.Name.Name, body)
	default:
		sym.TypeText = text + typeText(r.fset, spec.Type)
		if spec.Assign.IsValid() {
			sym.TypeText = text + "= " + typeText(r.fset, spec.Type)
		}
		if signature, isFunc := spec.Type.(*ast.FuncType); isFunc && !spec.Assign.IsValid() {
			sym.TypeText = text + signatureText(r.fset, signature)
		}
	}
	r.emit(sym)
}

// embeddedName is the field name Go gives an embedded type: its own name, without pointer or
// package qualifier.
func embeddedName(expr ast.Expr) string {
	switch typed := expr.(type) {
	case *ast.StarExpr:
		return embeddedName(typed.X)
	case *ast.IndexExpr:
		return embeddedName(typed.X)
	case *ast.IndexListExpr:
		return embeddedName(typed.X)
	case *ast.SelectorExpr:
		return typed.Sel.Name
	case *ast.Ident:
		return typed.Name
	}
	return ""
}

// tagOptions lists the options of a struct tag key (`omitzero` of `query:"tail,omitzero"`), or nil
// when the field has no such tag.
func tagOptions(field *ast.Field, key string) []string {
	if field.Tag == nil {
		return nil
	}
	tag, err := strconv.Unquote(field.Tag.Value)
	if err != nil {
		return nil
	}
	value, found := reflect.StructTag(tag).Lookup(key)
	if !found {
		return nil
	}
	return strings.Split(value, ",")[1:]
}

// hasOption says whether a field's tag under the key carries the option.
func hasOption(field *ast.Field, key string, option string) bool {
	for _, candidate := range tagOptions(field, key) {
		if candidate == option {
			return true
		}
	}
	return false
}

// paramWrapper names the `param` package wrapper a field type is (`Opt` or `Field`), or "" when it
// is neither: `param.Opt[bool]` is `Opt`, `param.Field[string]` is `Field`.
func paramWrapper(expr ast.Expr) string {
	if indexed, isIndexed := expr.(*ast.IndexExpr); isIndexed {
		expr = indexed.X
	}
	selector, isSelector := expr.(*ast.SelectorExpr)
	if !isSelector {
		return ""
	}
	if pkg, isIdent := selector.X.(*ast.Ident); !isIdent || pkg.Name != "param" {
		return ""
	}
	return selector.Sel.Name
}

// isOmittable says whether a caller may leave a field out, in the way the Stainless Go surfaces
// write it: a v2 `param.Opt[T]` field is optional; a v1 `param.Field[T]` field is optional unless
// its json tag says `required`; any other field is optional when a json, query, header or path tag
// says `omitempty` or `omitzero`.
func isOmittable(field *ast.Field) bool {
	switch paramWrapper(field.Type) {
	case "Opt":
		return true
	case "Field":
		return !hasOption(field, "json", "required")
	}
	for _, key := range []string{"json", "query", "header", "path"} {
		if hasOption(field, key, "omitempty") || hasOption(field, key, "omitzero") {
			return true
		}
	}
	return false
}

// readFields reads the exported fields of a struct, an embedded type as one field named after it.
// Fields an embedded type promotes are not repeated: they belong to the embedded type's own symbols.
func (r *reader) readFields(ownerName string, body *ast.StructType) {
	for _, field := range body.Fields.List {
		names := []string{embeddedName(field.Type)}
		if len(field.Names) > 0 {
			names = names[:0]
			for _, name := range field.Names {
				names = append(names, name.Name)
			}
		}
		for _, name := range names {
			if !ast.IsExported(name) {
				continue
			}
			r.emit(symbol{
				IsNullable: isNilable(field.Type, r.named, 0),
				IsOptional: isOmittable(field),
				Kind:       "property",
				Owner:      r.ownedBy(ownerName),
				Path:       r.qualify(ownerName) + "#" + name,
				TypeText:   typeText(r.fset, field.Type),
			})
		}
	}
}

// readMethods reads the exported methods of an interface.
func (r *reader) readMethods(ownerName string, body *ast.InterfaceType) {
	for _, method := range body.Methods.List {
		signature, isMethod := method.Type.(*ast.FuncType)
		if !isMethod || len(method.Names) == 0 || !method.Names[0].IsExported() {
			continue
		}
		sym := r.callableSymbol(r.qualify(ownerName)+"#"+method.Names[0].Name, "method", signature, signatureText(r.fset, signature))
		sym.Owner = r.ownedBy(ownerName)
		r.emit(sym)
	}
}

// isSealed says whether an interface has an unexported method, directly or through an embedded
// interface of this package: no other package can implement a sealed interface.
func (r *reader) isSealed(body *ast.InterfaceType, depth int) bool {
	for _, element := range body.Methods.List {
		if len(element.Names) > 0 {
			if !element.Names[0].IsExported() {
				return true
			}
			continue
		}
		embedded, isNamed := element.Type.(*ast.Ident)
		if !isNamed || depth >= maxAliasDepth {
			continue
		}
		if inner, found := r.interfaces[embedded.Name]; found && r.isSealed(inner, depth+1) {
			return true
		}
	}
	return false
}

// interfaceText writes `interface`, prefixed `sealed ` when an unexported method seals it, and
// followed by `{...}` listing its embedded types and type-set elements in order.
func (r *reader) interfaceText(body *ast.InterfaceType) string {
	var elements []string
	for _, element := range body.Methods.List {
		if len(element.Names) == 0 {
			elements = append(elements, typeText(r.fset, element.Type))
		}
	}
	sort.Strings(elements)
	text := "interface"
	if len(elements) > 0 {
		text += "{" + strings.Join(elements, "; ") + "}"
	}
	if r.isSealed(body, 0) {
		return "sealed " + text
	}
	return text
}

// valueSource is what a constant or variable specification declares, after a constant group's
// implicit repetition: its type, its value expressions and the position in the group.
type valueSource struct {
	typeExpr ast.Expr
	values   []ast.Expr
	index    int
}

// readValues reads the exported constants and variables of a declaration group. A constant with
// no value repeats the previous specification's type and values with its own `iota`.
func (r *reader) readValues(decl *ast.GenDecl) {
	kind := "variable"
	if decl.Tok == token.CONST {
		kind = "constant"
	}
	var previous valueSource
	for index, spec := range decl.Specs {
		valueSpec := spec.(*ast.ValueSpec)
		source := valueSource{typeExpr: valueSpec.Type, values: valueSpec.Values, index: index}
		if decl.Tok == token.CONST && len(valueSpec.Values) == 0 {
			source.typeExpr, source.values = previous.typeExpr, previous.values
		} else if decl.Tok == token.CONST {
			previous = source
		}
		for position, name := range valueSpec.Names {
			if name.IsExported() {
				r.emit(r.valueSymbol(kind, name.Name, source, position))
			}
		}
	}
}

// valueSymbol builds the symbol of one constant or variable. Its text is the type, then
// `= value` when there is a value; an `iota` value is followed by its position, `[iota=N]`.
func (r *reader) valueSymbol(kind string, name string, source valueSource, position int) symbol {
	sym := symbol{Kind: kind, Path: r.qualify(name)}
	var parts []string
	if source.typeExpr != nil {
		parts = append(parts, typeText(r.fset, source.typeExpr))
		sym.IsNullable = kind == "variable" && isNilable(source.typeExpr, r.named, 0)
	}
	if position < len(source.values) {
		value := source.values[position]
		text := "= " + exprText(r.fset, value)
		if mentionsIota(value) {
			text += " [iota=" + strconv.Itoa(source.index) + "]"
		}
		parts = append(parts, text)
	}
	sym.TypeText = strings.Join(parts, " ")
	return sym
}

// mentionsIota says whether a constant expression uses `iota`.
func mentionsIota(expr ast.Expr) bool {
	found := false
	ast.Inspect(expr, func(node ast.Node) bool {
		if ident, isIdent := node.(*ast.Ident); isIdent && ident.Name == "iota" {
			found = true
		}
		return !found
	})
	return found
}
