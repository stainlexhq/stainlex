// Package requestflag holds the command-line flags of a generated CLI's API commands: a flag knows
// where in the HTTP request its value goes (a path parameter, the query, a header or the body), and
// accepts relaxed YAML or JSON for structured values.
package requestflag

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/goccy/go-yaml"
	"github.com/urfave/cli/v3"
)

// FlagValue lists the Go types a request flag can hold. A pointer type is a nullable value: unset
// leaves it out of the request, the literal `null` sends JSON null, and anything else sends the value.
type FlagValue interface {
	[]any | []map[string]any | []DateTimeValue | []DateValue | []TimeValue | []string | []float64 |
		[]int64 | []bool | any | map[string]any | DateTimeValue | DateValue | TimeValue | string |
		float64 | int64 | bool | *string | *float64 | *int64 | *bool | *DateTimeValue | *DateValue |
		*TimeValue
}

// Flag is a urfave/cli flag whose value is placed in an API request. Exactly one of PathParam,
// QueryPath, HeaderPath, BodyPath or BodyRoot normally says where.
type Flag[T FlagValue] struct {
	Name        string               // the flag's name, without dashes
	Category    string               // the help category, if any
	DefaultText string               // the default shown in help
	HideDefault bool                 // whether help leaves the default out
	Usage       string               // the help text
	Sources     cli.ValueSourceChain // where else a value may come from, such as an environment variable
	Required    bool                 // whether the value must come from the flag or from piped data
	Hidden      bool                 // whether help leaves the flag out
	Local       bool                 // whether the flag applies to this command only, not its subcommands
	Default     T                    // the value when nothing sets it
	Aliases     []string             // other names of the flag
	Validator   func(T) error        // checks each value set

	QueryPath  string // the query parameter the value is sent as
	HeaderPath string // the header the value is sent as
	BodyPath   string // the body property the value is sent as
	BodyRoot   bool   // whether the value is the whole request body
	PathParam  string // the URL path parameter the value fills

	// Const marks a single-value parameter: Default is always sent, the flag counts as set, and the
	// user may still override it.
	Const bool

	// FileInput marks a `format: binary` parameter: the value is always a file path, with no `@`.
	FileInput bool

	// DataAliases are other keys piped YAML or JSON may use for this parameter.
	DataAliases []string

	count      int       // how many times the flag was set
	hasBeenSet bool      // whether a flag, a source or an inner flag set it
	applied    bool      // whether PreParse has run
	value      cli.Value // the parsed value
}

// InRequest is a flag whose value goes into an API request.
type InRequest interface {
	GetQueryPath() string
	GetHeaderPath() string
	GetBodyPath() string
	GetPathParam() string
	IsBodyRoot() bool
	IsFileInput() bool
	GetDataAliases() []string
}

// RequiredFlagOrStdin is a flag that must be given either on the command line or in piped data.
type RequiredFlagOrStdin interface {
	IsRequiredAsFlagOrStdin() bool
}

// RequestContents holds the values the set flags send, by part of the request.
type RequestContents struct {
	Queries map[string]any
	Headers map[string]any
	Body    any
}

var (
	_ cli.Flag                        = (*Flag[any])(nil)
	_ cli.CategorizableFlag           = (*Flag[any])(nil)
	_ cli.VisibleFlag                 = (*Flag[any])(nil)
	_ cli.RequiredFlag                = (*Flag[any])(nil)
	_ cli.DocGenerationMultiValueFlag = (*Flag[any])(nil)
	_ cli.Countable                   = (*Flag[any])(nil)
	_ cli.LocalFlag                   = (*Flag[any])(nil)
	_ InRequest                       = (*Flag[any])(nil)
)

// IsLocal tells whether the flag applies to its own command only.
func (f Flag[T]) IsLocal() bool { return f.Local }

// GetQueryPath returns the query parameter the value is sent as, if any.
func (f Flag[T]) GetQueryPath() string { return f.QueryPath }

// GetHeaderPath returns the header the value is sent as, if any.
func (f Flag[T]) GetHeaderPath() string { return f.HeaderPath }

// GetBodyPath returns the body property the value is sent as, if any.
func (f Flag[T]) GetBodyPath() string { return f.BodyPath }

// GetPathParam returns the URL path parameter the value fills, if any.
func (f Flag[T]) GetPathParam() string { return f.PathParam }

// IsBodyRoot tells whether the value is the whole request body.
func (f Flag[T]) IsBodyRoot() bool { return f.BodyRoot }

// IsFileInput tells whether the value is always a file path.
func (f Flag[T]) IsFileInput() bool { return f.FileInput }

// GetDataAliases returns the other keys piped data may use for the value.
func (f Flag[T]) GetDataAliases() []string { return f.DataAliases }

// valueType returns the type of the flag's value.
func (f *Flag[T]) valueType() reflect.Type { return reflect.TypeFor[T]() }

// sendsToRequest tells whether the flag has a place in the request.
func (f *Flag[T]) sendsToRequest() bool {
	return f.BodyPath != "" || f.BodyRoot || f.PathParam != "" || f.QueryPath != "" || f.HeaderPath != ""
}

// PreParse resets the value to the default and validates it; urfave/cli calls it before parsing.
func (f *Flag[T]) PreParse() error {
	f.value = &flagValue[T]{held: f.Default}
	f.applied = true
	if f.Validator != nil {
		return f.Validator(f.Default)
	}
	return nil
}

// PostParse fills an unset flag from its first source that has a value.
func (f *Flag[T]) PostParse() error {
	if f.hasBeenSet {
		return nil
	}
	raw, source, found := f.Sources.LookupWithSource()
	if !found {
		return nil
	}
	if raw != "" {
		if err := f.Set(f.Name, raw); err != nil {
			return fmt.Errorf("flag %s: cannot use %q from %s: %w", f.Name, raw, source, err)
		}
	}
	f.hasBeenSet = true
	return nil
}

// Set parses raw and marks the flag set. A list gains one element per call, and the first call replaces
// its default. A value that does not parse, or that the validator refuses, leaves the flag as it was.
func (f *Flag[T]) Set(_ string, raw string) error {
	f.count++
	if !f.applied && !f.hasBeenSet {
		if err := f.PreParse(); err != nil {
			return err
		}
	}
	var next flagValue[T]
	startsList := isSliceType(reflect.TypeFor[T]()) && !f.hasBeenSet
	if current, ok := f.value.(*flagValue[T]); ok && !startsList {
		next = *current
	}
	if err := next.Set(raw); err != nil {
		return err
	}
	if f.Validator != nil {
		if err := f.Validator(next.held); err != nil {
			return err
		}
	}
	f.value = &next
	f.hasBeenSet = true
	return nil
}

// setPipedList sets a list flag to piped elements, counting one use for each. On an error the flag is
// unchanged.
func (f *Flag[T]) setPipedList(elements reflect.Value) error {
	list, err := parsePipedList[T](elements)
	if err != nil {
		return err
	}
	if f.Validator != nil {
		if err := f.Validator(list); err != nil {
			return err
		}
	}
	f.value = &flagValue[T]{held: list}
	f.count += elements.Len()
	f.hasBeenSet = true
	return nil
}

// Get returns the parsed value, or the default before any parsing.
func (f *Flag[T]) Get() any {
	if f.value == nil {
		return f.Default
	}
	return f.value.Get()
}

// String renders the flag's line in help.
func (f *Flag[T]) String() string { return cli.FlagStringer(f) }

// IsSet tells whether the flag has a value to send: one it was given, or a constant.
func (f *Flag[T]) IsSet() bool { return f.hasBeenSet || f.Const }

// Names returns the flag's name, then its aliases.
func (f *Flag[T]) Names() []string { return cli.FlagNames(f.Name, f.Aliases) }

// IsVisible tells whether help lists the flag.
func (f *Flag[T]) IsVisible() bool { return !f.Hidden }

// GetCategory returns the flag's help category.
func (f *Flag[T]) GetCategory() string { return f.Category }

// SetCategory sets the flag's help category.
func (f *Flag[T]) SetCategory(category string) {
	f.Category = category
}

// IsRequired tells urfave/cli to enforce the flag itself. A request flag never asks it to, because
// piped data may supply the value; GetMissingRequiredFlags checks those instead.
func (f *Flag[T]) IsRequired() bool {
	return f.Required && !f.Const && !f.sendsToRequest()
}

// IsRequiredAsFlagOrStdin tells whether the flag or piped data must supply the value.
func (f *Flag[T]) IsRequiredAsFlagOrStdin() bool {
	return f.Required && !f.Const
}

// TakesValue is false only for a plain boolean flag, which is given as `--flag` alone.
func (f *Flag[T]) TakesValue() bool {
	var zero T
	return !isKind(reflect.TypeOf(zero), reflect.Bool)
}

// GetUsage returns the flag's help text.
func (f *Flag[T]) GetUsage() string { return f.Usage }

// GetDefaultText returns the default shown in help.
func (f *Flag[T]) GetDefaultText() string { return f.DefaultText }

// GetEnvVars returns the environment variables the flag can read its value from.
func (f *Flag[T]) GetEnvVars() []string { return f.Sources.EnvKeys() }

// IsDefaultVisible tells whether help shows the default.
func (f *Flag[T]) IsDefaultVisible() bool { return !f.HideDefault }

// Count returns how many times Set was called.
func (f *Flag[T]) Count() int { return f.count }

// GetValue renders the current value for help.
func (f *Flag[T]) GetValue() string {
	if f.value == nil {
		return ""
	}
	return f.value.String()
}

// TypeName names the value's kind in help: `string`, `int`, `float`, `boolean`, `date`, `datetime`,
// `time` or `any`; a list names its element, and a map `key=value`.
func (f *Flag[T]) TypeName() string {
	return describeType(reflect.TypeOf(f.Default))
}

// IsMultiValueFlag is true for a list or a map flag.
func (f *Flag[T]) IsMultiValueFlag() bool {
	return isSliceType(reflect.TypeOf(f.Default)) || isKind(reflect.TypeOf(f.Default), reflect.Map)
}

// IsBoolFlag is true only for a plain boolean: `*bool` needs an explicit `true`, `false` or `null`.
func (f *Flag[T]) IsBoolFlag() bool {
	_, isBool := any(f.Default).(bool)
	return isBool
}

// SetInnerField sets one field of the flag's object, or of the last object of its list, and marks the
// flag set; an inner flag calls it. A flag that was never prepared starts from an empty value.
func (f *Flag[T]) SetInnerField(field string, fieldValue any) {
	holder, ok := f.value.(*flagValue[T])
	if !ok {
		holder = &flagValue[T]{}
		f.value = holder
	}
	holder.SetInnerField(field, fieldValue)
	f.hasBeenSet = true
}

// SeedInnerCollection makes an untyped flag that holds nothing ready to take inner fields, as an empty
// list of objects or an empty object. It changes no other flag, and does not mark the flag set.
func (f *Flag[T]) SeedInnerCollection(isArrayOfObjects bool) {
	untyped, ok := any(f).(*Flag[any])
	if !ok {
		return
	}
	if holder, ok := untyped.value.(*flagValue[any]); ok && holder.held != nil {
		return
	}
	var seed any = map[string]any{}
	if isArrayOfObjects {
		seed = []map[string]any{}
	}
	untyped.value = &flagValue[any]{held: seed}
}

// SettableInnerField is a flag whose object value an inner flag can set a field on.
type SettableInnerField interface {
	SetInnerField(string, any)
}

// InnerFieldSeeder is a flag that can prepare an untyped value before an inner field is set on it.
type InnerFieldSeeder interface {
	SeedInnerCollection(isArrayOfObjects bool)
}

// Ptr returns a pointer to a copy of value, for the Default of a nullable flag.
func Ptr[T any](value T) *T {
	return &value
}

// ExtractRequestContents returns what a command's set flags send, by part of the request. A body-root
// flag's value is the whole body. Path parameters are left out: the command reads them itself.
func ExtractRequestContents(cmd *cli.Command) RequestContents {
	fields := map[string]any{}
	contents := RequestContents{Queries: map[string]any{}, Headers: map[string]any{}, Body: fields}
	for _, flag := range cmd.Flags {
		target, ok := flag.(InRequest)
		if !ok || !flag.IsSet() {
			continue
		}
		sent := flag.Get()
		if path := target.GetQueryPath(); path != "" {
			contents.Queries[path] = sent
		}
		if path := target.GetHeaderPath(); path != "" {
			contents.Headers[path] = sent
		}
		if path := target.GetBodyPath(); path != "" {
			fields[path] = sent
		}
		if target.IsBodyRoot() {
			contents.Body = sent
		}
	}
	return contents
}

// GetMissingRequiredFlags returns a command's required flags that neither the command line nor the piped
// body supplies, in the command's order. A nil body means nothing was piped.
func GetMissingRequiredFlags(cmd *cli.Command, body any) []cli.Flag {
	missing := []cli.Flag{}
	for _, flag := range cmd.Flags {
		if !flag.IsSet() && needsValue(flag, body) {
			missing = append(missing, flag)
		}
	}
	return missing
}

// needsValue tells whether an unset flag is required and the piped body does not stand in for it.
func needsValue(flag cli.Flag, body any) bool {
	if strict, ok := flag.(cli.RequiredFlag); ok && strict.IsRequired() {
		return true
	}
	lenient, ok := flag.(RequiredFlagOrStdin)
	return ok && lenient.IsRequiredAsFlagOrStdin() && !bodySupplies(body, flag)
}

// bodySupplies tells whether the piped body holds a body flag's value.
func bodySupplies(body any, flag cli.Flag) bool {
	target, ok := flag.(InRequest)
	if !ok || body == nil {
		return false
	}
	if target.IsBodyRoot() {
		return true
	}
	fields, isObject := body.(map[string]any)
	if !isObject || target.GetBodyPath() == "" {
		return false
	}
	_, supplied := fields[target.GetBodyPath()]
	return supplied
}

// ApplyStdinDataToFlags sets each unset path, query and header flag from piped data, by its request
// key or one of its data aliases, so piped data can satisfy them. Body flags are left alone: the
// caller merges the piped body itself. An inner flag is set from the object under its outer flag's
// body key, unless the command line already set that field or set the outer flag to null. A piped null
// supplies only a flag that can hold null. A piped list sets a list flag as if the flag were repeated
// for each element; a list or an object for a flag that cannot hold one is an error.
func ApplyStdinDataToFlags(cmd *cli.Command, data map[string]any) error {
	for _, flag := range cmd.Flags {
		if flag.IsSet() {
			continue
		}
		pipedValue, found := findPipedValue(flag, data)
		if !found {
			continue
		}
		name := flag.Names()[0]
		if err := setPipedValue(flag, pipedValue); err != nil {
			return fmt.Errorf("piped value for --%s is not valid: %w", name, err)
		}
	}
	return nil
}

// pipedFlag is a flag that piped data can set by the type of its value.
type pipedFlag interface {
	valueType() reflect.Type
	setPipedList(elements reflect.Value) error
}

// setPipedValue sets a flag from one piped value. A list flag takes a piped list element by element, and
// any other piped value as its only element.
func setPipedValue(flag cli.Flag, pipedValue any) error {
	if target, ok := flag.(pipedFlag); ok {
		holds := target.valueType()
		if isSliceType(holds) {
			if elements := reflect.ValueOf(pipedValue); elements.Kind() == reflect.Slice {
				return target.setPipedList(elements)
			}
			holds = holds.Elem()
		}
		if err := checkPipedShape(pipedValue, holds); err != nil {
			return err
		}
	}
	raw, err := renderPipedValue(pipedValue)
	if err != nil {
		return err
	}
	return flag.Set(flag.Names()[0], raw)
}

// parsePipedList parses each piped element as an element of the list type T. An error names the
// element's position, counted from 1.
func parsePipedList[T FlagValue](elements reflect.Value) (T, error) {
	listType := reflect.TypeFor[T]()
	list := flagValue[T]{held: reflect.MakeSlice(listType, 0, elements.Len()).Interface().(T)}
	for index := range elements.Len() {
		element := elements.Index(index).Interface()
		err := checkPipedShape(element, listType.Elem())
		if err == nil {
			var raw string
			if raw, err = renderPipedValue(element); err == nil {
				err = list.Set(raw)
			}
		}
		if err != nil {
			var none T
			return none, fmt.Errorf("element %d: %w", index+1, err)
		}
	}
	return list.held, nil
}

// checkPipedShape returns an error when a piped null, list or object meets a type that cannot hold it.
// Without the check, a text flag would take its JSON as the text.
func checkPipedShape(pipedValue any, holds reflect.Type) error {
	if pipedValue == nil {
		if canHoldNull(holds) {
			return nil
		}
		return fmt.Errorf("null is given where a %s is needed", describeType(holds))
	}
	if isKind(holds, reflect.Interface) {
		return nil
	}
	switch reflect.TypeOf(pipedValue).Kind() {
	case reflect.Slice:
		return errors.New("a list is given where a single value is needed")
	case reflect.Map:
		if !isKind(holds, reflect.Map) {
			return fmt.Errorf("an object is given where a %s is needed", describeType(holds))
		}
	}
	return nil
}

// findPipedValue finds a flag's value in piped data. A null the flag cannot hold is not a value.
func findPipedValue(flag cli.Flag, data map[string]any) (any, bool) {
	typed, ok := flag.(pipedFlag)
	allowNull := ok && canHoldNull(typed.valueType())
	if inner, ok := flag.(HasOuterFlag); ok {
		outer, ok := inner.GetOuterFlag().(InRequest)
		if !ok || outer.GetBodyPath() == "" || outerHoldsField(inner) {
			return nil, false
		}
		nested, ok := data[outer.GetBodyPath()].(map[string]any)
		if !ok {
			return nil, false
		}
		return lookupFirst(nested, append([]string{inner.GetInnerField()}, inner.GetDataAliases()...), allowNull)
	}
	target, ok := flag.(InRequest)
	if !ok {
		return nil, false
	}
	for _, key := range []string{target.GetQueryPath(), target.GetHeaderPath(), target.GetPathParam()} {
		if key == "" {
			continue
		}
		if pipedValue, found := lookupFirst(data, append([]string{key}, target.GetDataAliases()...), allowNull); found {
			return pipedValue, true
		}
	}
	return nil, false
}

// outerHoldsField tells whether the command line already set an inner flag's field on its outer flag,
// through either flag. An inner flag never reports itself set, so its outer flag's value says. An outer
// flag set to null holds every field: the user asked for no object at all.
func outerHoldsField(inner HasOuterFlag) bool {
	outer := inner.GetOuterFlag()
	if !outer.IsSet() {
		return false
	}
	outerValue := outer.Get()
	object, isObject := outerValue.(map[string]any)
	if outerValue == nil || (isObject && object == nil) {
		return true
	}
	_, held := object[inner.GetInnerField()]
	return held
}

// lookupFirst returns the value of the first non-empty key present in data, passing over a null unless
// allowNull is true.
func lookupFirst(data map[string]any, keys []string, allowNull bool) (any, bool) {
	for _, key := range keys {
		if key == "" {
			continue
		}
		if found, ok := data[key]; ok && (found != nil || allowNull) {
			return found, true
		}
	}
	return nil, false
}

// renderPipedValue turns a piped value into the text a flag's Set reads back as the same value: a string
// unquoted, a boolean or number as Go prints it, and anything else as JSON.
func renderPipedValue(pipedValue any) (string, error) {
	if text, ok := pipedValue.(string); ok {
		return text, nil
	}
	switch reflect.ValueOf(pipedValue).Kind() {
	case reflect.Bool, reflect.Float32, reflect.Float64,
		reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64,
		reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		return fmt.Sprint(pipedValue), nil
	}
	encoded, err := json.Marshal(pipedValue)
	if err != nil {
		return "", fmt.Errorf("cannot be written as JSON: %w", err)
	}
	return string(encoded), nil
}

// flagValue is the cli.Value behind a Flag.
type flagValue[T FlagValue] struct {
	held T
}

// Set parses raw into the value; a list appends it as one more element.
func (v *flagValue[T]) Set(raw string) error {
	listType := reflect.TypeOf(v.held)
	if !isSliceType(listType) {
		parsed, err := parseValue[T](raw)
		if err != nil {
			return err
		}
		v.held = parsed
		return nil
	}
	element, err := parseElement(listType.Elem(), raw)
	if err != nil {
		return err
	}
	list := reflect.ValueOf(v.held)
	if list.IsNil() {
		list = reflect.MakeSlice(listType, 0, 1)
	}
	appended := reflect.ValueOf(element)
	if element == nil {
		appended = reflect.Zero(listType.Elem())
	}
	v.held = reflect.Append(list, appended).Interface().(T)
	return nil
}

// parseElement parses one element of a list flag by the list's element type.
func parseElement(elementType reflect.Type, raw string) (any, error) {
	switch elementType {
	case reflect.TypeFor[string]():
		return parseValue[string](raw)
	case reflect.TypeFor[int64]():
		return parseValue[int64](raw)
	case reflect.TypeFor[float64]():
		return parseValue[float64](raw)
	case reflect.TypeFor[bool]():
		return parseValue[bool](raw)
	case reflect.TypeFor[DateTimeValue]():
		return parseValue[DateTimeValue](raw)
	case reflect.TypeFor[DateValue]():
		return parseValue[DateValue](raw)
	case reflect.TypeFor[TimeValue]():
		return parseValue[TimeValue](raw)
	case reflect.TypeFor[map[string]any]():
		return parseValue[map[string]any](raw)
	}
	return parseValue[any](raw)
}

// Get returns the held value.
func (v *flagValue[T]) Get() any { return v.held }

// IsBoolFlag is true for a plain boolean value.
func (v *flagValue[T]) IsBoolFlag() bool {
	_, isBool := any(v.held).(bool)
	return isBool
}

// String renders the value for help: `null` for a nil nullable value, one line of YAML for objects and
// untyped values, and Go's own formatting for everything else.
func (v *flagValue[T]) String() string {
	shape := reflect.TypeFor[T]()
	if shape.Kind() == reflect.Pointer {
		pointer := reflect.ValueOf(v.held)
		if pointer.IsNil() {
			return "null"
		}
		return fmt.Sprint(pointer.Elem().Interface())
	}
	if isSliceType(shape) {
		shape = shape.Elem()
	}
	if isKind(shape, reflect.Map) || isKind(shape, reflect.Interface) {
		if line, ok := renderYAMLLine(v.held); ok {
			return line
		}
	}
	return fmt.Sprint(v.held)
}

// renderYAMLLine writes a value as one line of YAML, or returns false when it has no YAML form. Flow
// style still spreads a text with line breaks over several lines, so that value is written in YAML's
// JSON form, which escapes them.
func renderYAMLLine(value any) (string, bool) {
	for _, style := range []yaml.EncodeOption{yaml.Flow(true), yaml.JSON()} {
		encoded, err := yaml.MarshalWithOptions(value, style)
		if err != nil {
			return "", false
		}
		if line := strings.TrimSuffix(string(encoded), "\n"); !strings.Contains(line, "\n") {
			return line, true
		}
	}
	return "", false
}

// SetInnerField sets one field of the held object, or of the last object of a held list; any other value
// stays as it is. The object is copied first, so a flag's Default never changes.
func (v *flagValue[T]) SetInnerField(field string, fieldValue any) {
	var updated any
	switch held := any(v.held).(type) {
	case map[string]any:
		updated = withField(held, field, fieldValue)
	case []map[string]any:
		updated = withFieldOnLast(held, field, fieldValue)
	case []any:
		if !holdsOnlyObjects(held) {
			return
		}
		updated = withFieldOnLast(held, field, fieldValue)
	default:
		return
	}
	v.held = updated.(T)
}

// withField returns a copy of an object, which may be nil, with one field set.
func withField(object map[string]any, field string, fieldValue any) map[string]any {
	copied := maps.Clone(object)
	if copied == nil {
		copied = map[string]any{}
	}
	copied[field] = fieldValue
	return copied
}

// withFieldOnLast returns a copy of a list of objects with a field set on its last object, or on a new
// object at the end when there is no last object or it already has the field.
func withFieldOnLast[E any](objects []E, field string, fieldValue any) []E {
	copied := slices.Clone(objects)
	if last := len(copied) - 1; last >= 0 {
		object, _ := any(copied[last]).(map[string]any)
		if _, taken := object[field]; object != nil && !taken {
			copied[last] = any(withField(object, field, fieldValue)).(E)
			return copied
		}
	}
	return append(copied, any(withField(nil, field, fieldValue)).(E))
}

// holdsOnlyObjects tells whether each element of an untyped list is an object or null.
func holdsOnlyObjects(list []any) bool {
	for _, element := range list {
		if _, isObject := element.(map[string]any); !isObject && element != nil {
			return false
		}
	}
	return true
}

// parseValue parses one command-line value as T. Numbers accept Go's prefixes (`0x`), dates and times
// accept several layouts, and `null` is nil for a nullable or object value. Any other type is read as
// relaxed YAML (a superset of JSON); text that is not YAML but reads as a plain word is kept as a string, and a value starting with `@` is kept for the file reader.
func parseValue[T FlagValue](raw string) (T, error) {
	var zero T
	if raw == "null" && acceptsNull(zero) {
		return zero, nil
	}
	parsed, err := parseScalar(any(zero), raw)
	if err == errNotScalar {
		parsed, err = parseStructured[T](raw)
	}
	if err != nil {
		return zero, err
	}
	if parsed == nil {
		return zero, nil
	}
	typed, ok := parsed.(T)
	if !ok {
		return zero, fmt.Errorf("cannot convert %q (%v) to %v", raw, parsed, reflect.TypeFor[T]())
	}
	return typed, nil
}

// acceptsNull tells whether `null` stands for nil in a value of this type.
func acceptsNull(zero any) bool {
	switch zero.(type) {
	case *string, *int64, *float64, *bool, *DateValue, *DateTimeValue, *TimeValue, map[string]any:
		return true
	}
	return false
}

// canHoldNull tells whether a flag of a type can hold null: a nullable, object or untyped one can.
func canHoldNull(valueType reflect.Type) bool {
	return isKind(valueType, reflect.Pointer) || isKind(valueType, reflect.Map) ||
		isKind(valueType, reflect.Interface)
}

// errNotScalar says parseScalar has no rule for the type.
var errNotScalar = errors.New("not a scalar type")

// parseScalar parses raw as the scalar type of zero, or its pointer, returning errNotScalar for any
// other type.
func parseScalar(zero any, raw string) (any, error) {
	switch zero.(type) {
	case string:
		return raw, nil
	case *string:
		return &raw, nil
	case int64:
		return strconv.ParseInt(raw, 0, 64)
	case *int64:
		return pointerTo(strconv.ParseInt(raw, 0, 64))
	case float64:
		return strconv.ParseFloat(raw, 64)
	case *float64:
		return pointerTo(strconv.ParseFloat(raw, 64))
	case bool:
		return strconv.ParseBool(raw)
	case *bool:
		return pointerTo(strconv.ParseBool(raw))
	}
	return parseTemporal(zero, raw)
}

// parseTemporal parses raw as the date, date-time or time type of zero, or its pointer.
func parseTemporal(zero any, raw string) (any, error) {
	switch zero.(type) {
	case DateValue:
		var parsed DateValue
		err := (&parsed).Parse(raw)
		return parsed, err
	case *DateValue:
		var parsed DateValue
		return &parsed, (&parsed).Parse(raw)
	case DateTimeValue:
		var parsed DateTimeValue
		err := (&parsed).Parse(raw)
		return parsed, err
	case *DateTimeValue:
		var parsed DateTimeValue
		return &parsed, (&parsed).Parse(raw)
	case TimeValue:
		var parsed TimeValue
		err := (&parsed).Parse(raw)
		return parsed, err
	case *TimeValue:
		var parsed TimeValue
		return &parsed, (&parsed).Parse(raw)
	}
	return nil, errNotScalar
}

// pointerTo returns a pointer to a parsed value, or the parse error.
func pointerTo[V any](parsed V, err error) (any, error) {
	if err != nil {
		return nil, err
	}
	return &parsed, nil
}

// parseStructured parses raw as relaxed YAML into T.
func parseStructured[T FlagValue](raw string) (any, error) {
	if strings.HasPrefix(raw, "@") {
		return raw, nil
	}
	var decoded T
	err := yaml.Unmarshal([]byte(raw), &decoded)
	if err == nil {
		return any(decoded), nil
	}
	if isPlainWord(raw) {
		return raw, nil
	}
	return nil, fmt.Errorf("not valid YAML or JSON: %w", err)
}

// isPlainWord tells whether text that is not YAML is still plainly one word, so it is kept as a string:
// it holds only letters, digits, `_`, `-`, `.` and `=`.
func isPlainWord(text string) bool {
	for _, char := range text {
		if !unicode.IsLetter(char) && !unicode.IsDigit(char) && !strings.ContainsRune("_-.=", char) {
			return false
		}
	}
	return true
}

// describeType names a value type in help, as TypeName documents. A nullable type is named after the
// type it points to, and the nil type of an untyped flag has no name.
func describeType(valueType reflect.Type) string {
	if valueType == nil {
		return ""
	}
	switch valueType {
	case reflect.TypeFor[DateTimeValue]():
		return "datetime"
	case reflect.TypeFor[DateValue]():
		return "date"
	case reflect.TypeFor[TimeValue]():
		return "time"
	}
	switch valueType.Kind() {
	case reflect.Pointer, reflect.Slice:
		return describeType(valueType.Elem())
	case reflect.Map:
		return describeType(valueType.Key()) + "=" + describeType(valueType.Elem())
	case reflect.String:
		return "string"
	case reflect.Bool:
		return "boolean"
	case reflect.Float32, reflect.Float64:
		return "float"
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64,
		reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		return "int"
	}
	if valueType.Name() == "" {
		return "any"
	}
	return strings.ToLower(valueType.Name())
}

// isSliceType tells whether a type is a slice.
func isSliceType(valueType reflect.Type) bool {
	return isKind(valueType, reflect.Slice)
}

// isKind tells whether a possibly nil type has a kind.
func isKind(valueType reflect.Type, kind reflect.Kind) bool {
	return valueType != nil && valueType.Kind() == kind
}

// DateValue is a date flag value, normalised to `2006-01-02`.
type DateValue string

// DateTimeValue is a date-time flag value, normalised to RFC 3339.
type DateTimeValue string

// TimeValue is a time-of-day flag value, normalised to `15:04:05`.
type TimeValue string

// String returns the normalised date.
func (d DateValue) String() string { return string(d) }

// String returns the normalised date-time.
func (d DateTimeValue) String() string { return string(d) }

// String returns the normalised time of day.
func (t TimeValue) String() string { return string(t) }

// dateLayouts are the layouts a date flag accepts.
var dateLayouts = []string{"2006-01-02", "01/02/2006", "Jan 2, 2006", "January 2, 2006", "2-Jan-2006"}

// dateTimeLayouts are the layouts a date-time flag accepts.
var dateTimeLayouts = []string{
	time.RFC3339, time.RFC3339Nano, "2006-01-02T15:04:05", "2006-01-02 15:04:05",
	time.RFC1123, time.RFC822, time.ANSIC,
}

// timeLayouts are the layouts a time flag accepts.
var timeLayouts = []string{"15:04:05", "15:04:05.999999999Z07:00", "3:04:05PM", "3:04 PM", "15:04", time.Kitchen}

// parseWithLayouts reads text in the first of several time layouts that accepts it. The error shows the
// accepted layouts, which are written as example values.
func parseWithLayouts(text string, layouts []string) (time.Time, error) {
	for _, layout := range layouts {
		if parsed, err := time.Parse(layout, text); err == nil {
			return parsed, nil
		}
	}
	return time.Time{}, fmt.Errorf("%q is not written like any of: %s", text, strings.Join(layouts, "; "))
}

// Parse reads a date in any accepted layout.
func (d *DateValue) Parse(text string) error {
	parsed, err := parseWithLayouts(text, dateLayouts)
	if err != nil {
		return fmt.Errorf("not a date: %w", err)
	}
	*d = DateValue(parsed.Format("2006-01-02"))
	return nil
}

// Parse reads a date-time in any accepted layout.
func (d *DateTimeValue) Parse(text string) error {
	parsed, err := parseWithLayouts(text, dateTimeLayouts)
	if err != nil {
		return fmt.Errorf("not a date-time: %w", err)
	}
	*d = DateTimeValue(parsed.Format(time.RFC3339))
	return nil
}

// Parse reads a time of day in any accepted layout.
func (t *TimeValue) Parse(text string) error {
	parsed, err := parseWithLayouts(text, timeLayouts)
	if err != nil {
		return fmt.Errorf("not a time of day: %w", err)
	}
	*t = TimeValue(parsed.Format("15:04:05"))
	return nil
}
