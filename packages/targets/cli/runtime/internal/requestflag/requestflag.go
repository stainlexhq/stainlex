// Package requestflag holds the command-line flags of a generated CLI's API commands: a flag knows
// where in the HTTP request its value goes (a path parameter, the query, a header or the body), and
// accepts relaxed YAML or JSON for structured values.
package requestflag

import (
	"errors"
	"fmt"
	"reflect"
	"strconv"
	"strings"
	"time"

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

func (f Flag[T]) IsLocal() bool            { return f.Local }
func (f Flag[T]) GetQueryPath() string     { return f.QueryPath }
func (f Flag[T]) GetHeaderPath() string    { return f.HeaderPath }
func (f Flag[T]) GetBodyPath() string      { return f.BodyPath }
func (f Flag[T]) GetPathParam() string     { return f.PathParam }
func (f Flag[T]) IsBodyRoot() bool         { return f.BodyRoot }
func (f Flag[T]) IsFileInput() bool        { return f.FileInput }
func (f Flag[T]) GetDataAliases() []string { return f.DataAliases }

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

// Set takes one command-line value.
func (f *Flag[T]) Set(_ string, raw string) error {
	panic("not implemented")
}

// Get returns the parsed value, or the default before any parsing.
func (f *Flag[T]) Get() any {
	if f.value == nil {
		return f.Default
	}
	return f.value.Get()
}

func (f *Flag[T]) String() string      { return cli.FlagStringer(f) }
func (f *Flag[T]) IsSet() bool         { return f.hasBeenSet || f.Const }
func (f *Flag[T]) Names() []string     { return cli.FlagNames(f.Name, f.Aliases) }
func (f *Flag[T]) IsVisible() bool     { return !f.Hidden }
func (f *Flag[T]) GetCategory() string { return f.Category }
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

func (f *Flag[T]) GetUsage() string       { return f.Usage }
func (f *Flag[T]) GetDefaultText() string { return f.DefaultText }
func (f *Flag[T]) GetEnvVars() []string   { return f.Sources.EnvKeys() }
func (f *Flag[T]) IsDefaultVisible() bool { return !f.HideDefault }
func (f *Flag[T]) Count() int             { return f.count }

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

// SetInnerField sets one field of the value; an inner flag calls it.
func (f *Flag[T]) SetInnerField(field string, fieldValue any) {
	panic("not implemented")
}

// SeedInnerCollection makes an untyped value ready to take inner fields.
func (f *Flag[T]) SeedInnerCollection(isArrayOfObjects bool) {
	panic("not implemented")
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

// ExtractRequestContents returns what the set flags send, by part of the request.
func ExtractRequestContents(cmd *cli.Command) RequestContents {
	panic("not implemented")
}

// GetMissingRequiredFlags returns the required flags nobody supplied.
func GetMissingRequiredFlags(cmd *cli.Command, body any) []cli.Flag {
	panic("not implemented")
}

// ApplyStdinDataToFlags sets each unset path, query and header flag from piped data, by its request
// key or one of its data aliases, so piped data can satisfy them. Body flags are left alone: the
// caller merges the piped body itself. An inner flag is set from the object under its outer flag's
// body key, unless the command line already set that field.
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
		raw, err := renderPipedValue(pipedValue)
		if err != nil {
			return fmt.Errorf("piped value for --%s: %w", name, err)
		}
		if err := flag.Set(name, raw); err != nil {
			return fmt.Errorf("piped value for --%s is not valid: %w", name, err)
		}
	}
	return nil
}

// findPipedValue finds a flag's value in piped data.
func findPipedValue(flag cli.Flag, data map[string]any) (any, bool) {
	if inner, ok := flag.(HasOuterFlag); ok {
		outer, ok := inner.GetOuterFlag().(InRequest)
		if !ok || outer.GetBodyPath() == "" || outerHoldsField(inner) {
			return nil, false
		}
		nested, ok := data[outer.GetBodyPath()].(map[string]any)
		if !ok {
			return nil, false
		}
		return lookupFirst(nested, append([]string{inner.GetInnerField()}, inner.GetDataAliases()...))
	}
	target, ok := flag.(InRequest)
	if !ok {
		return nil, false
	}
	for _, key := range []string{target.GetQueryPath(), target.GetHeaderPath(), target.GetPathParam()} {
		if key == "" {
			continue
		}
		if pipedValue, found := lookupFirst(data, append([]string{key}, target.GetDataAliases()...)); found {
			return pipedValue, true
		}
	}
	return nil, false
}

// outerHoldsField tells whether the command line already set an inner flag's field on its outer flag,
// through either flag. An inner flag never reports itself set, so its outer flag's value says.
func outerHoldsField(inner HasOuterFlag) bool {
	outer := inner.GetOuterFlag()
	if !outer.IsSet() {
		return false
	}
	object, _ := outer.Get().(map[string]any)
	_, held := object[inner.GetInnerField()]
	return held
}

// lookupFirst returns the value of the first non-empty key present in data.
func lookupFirst(data map[string]any, keys []string) (any, bool) {
	for _, key := range keys {
		if key == "" {
			continue
		}
		if found, ok := data[key]; ok {
			return found, true
		}
	}
	return nil, false
}

// renderPipedValue turns a piped value into the text a flag's Set reads.
func renderPipedValue(pipedValue any) (string, error) {
	panic("not implemented")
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

func (v *flagValue[T]) Get() any { return v.held }

// IsBoolFlag is true for a plain boolean value.
func (v *flagValue[T]) IsBoolFlag() bool {
	_, isBool := any(v.held).(bool)
	return isBool
}

// String renders the value for help.
func (v *flagValue[T]) String() string {
	panic("not implemented")
}

// SetInnerField sets one field of the held object or list of objects.
func (v *flagValue[T]) SetInnerField(field string, fieldValue any) {
	panic("not implemented")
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

// isPlainWord tells whether text that is not YAML may be kept as a string.
func isPlainWord(text string) bool {
	panic("not implemented")
}

// describeType names a value type in help, as TypeName documents.
func describeType(valueType reflect.Type) string {
	panic("not implemented")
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

func (d DateValue) String() string     { return string(d) }
func (d DateTimeValue) String() string { return string(d) }
func (t TimeValue) String() string     { return string(t) }

// dateLayouts are the layouts a date flag accepts.
var dateLayouts = []string{"2006-01-02", "01/02/2006", "Jan 2, 2006", "January 2, 2006", "2-Jan-2006"}

// dateTimeLayouts are the layouts a date-time flag accepts.
var dateTimeLayouts = []string{
	time.RFC3339, time.RFC3339Nano, "2006-01-02T15:04:05", "2006-01-02 15:04:05",
	time.RFC1123, time.RFC822, time.ANSIC,
}

// timeLayouts are the layouts a time flag accepts.
var timeLayouts = []string{"15:04:05", "15:04:05.999999999Z07:00", "3:04:05PM", "3:04 PM", "15:04", time.Kitchen}

// parseWithLayouts reads text in one of several time layouts.
func parseWithLayouts(text string, layouts []string) (time.Time, error) {
	panic("not implemented")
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
