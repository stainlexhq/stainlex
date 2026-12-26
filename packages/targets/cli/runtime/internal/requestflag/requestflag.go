// Package requestflag holds the command-line flags of a generated CLI's API commands: a flag knows
// where in the HTTP request its value goes (a path parameter, the query, a header or the body), and
// accepts relaxed YAML or JSON for structured values.
package requestflag

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"math"
	"math/big"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/goccy/go-yaml"
	"github.com/urfave/cli/v3"
)

// FlagValue lists the Go types a request flag can hold. A pointer type is a nullable value: unset
// leaves it out of the request, the literal `null` sends JSON null, and anything else sends the value.
type FlagValue interface {
	[]any | []map[string]any | []DateTimeValue | []DateValue | []TimeValue | []string | []NumberValue |
		[]int64 | []bool | any | map[string]any | DateTimeValue | DateValue | TimeValue | string |
		NumberValue | float64 | int64 | bool | *string | *NumberValue | *int64 | *bool | *DateTimeValue |
		*DateValue | *TimeValue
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

	// Nullable lets a list be null: `null` as its only use, or piped. The text is then written `"null"`. A
	// single value is nullable when T is a pointer.
	Nullable bool

	// DataAliases are other keys YAML or JSON, piped or typed, may use for this parameter.
	DataAliases []string

	// AllowedValues are the values the API documents for the parameter, or for each element of a list. Help
	// lists them and completion offers them; another value is sent too, for the API to judge.
	AllowedValues []string

	count      int       // how many times the flag was set
	hasBeenSet bool      // whether a flag, a source or an inner flag set it
	applied    bool      // whether PreParse has run
	value      cli.Value // the parsed value

	// origins holds where the value came from, then the parts that came from elsewhere, oldest first.
	origins []partOrigin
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

// Origin says where a flag's value, or a part of it, came from. Only OriginCommandLine lets a value name a
// file to read; treat every other origin, known or not, as text.
type Origin int

const (
	// OriginUnknown is a part that is not in the value, or whose origin nobody recorded.
	OriginUnknown Origin = iota
	// OriginDefault is the flag's own default.
	OriginDefault
	// OriginEnvironment is another source of the flag, such as an environment variable.
	OriginEnvironment
	// OriginCommandLine is a value typed on the command line.
	OriginCommandLine
	// OriginPiped is piped data.
	OriginPiped
)

// HasOrigin is a flag that knows where each part of its value came from.
type HasOrigin interface {
	// OriginOf returns the origin of the part of the value at path: object keys and list positions, from
	// the outside in. A part made of smaller ones is OriginCommandLine only when all of them are.
	OriginOf(path ...string) Origin
}

// partOrigin is the origin of one part of a value, and of everything below it that has none of its own.
type partOrigin struct {
	path   []string
	origin Origin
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
	_ HasOrigin                       = (*Flag[any])(nil)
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

// GetAllowedValues returns the values the API documents for the value.
func (f Flag[T]) GetAllowedValues() []string { return f.AllowedValues }

// valueType returns the type of the flag's value.
func (f *Flag[T]) valueType() reflect.Type { return reflect.TypeFor[T]() }

// OriginOf returns where the part of the value at path came from, as HasOrigin describes.
func (f *Flag[T]) OriginOf(path ...string) Origin {
	if !holdsPart(f.Get(), path) {
		return OriginUnknown
	}
	origin := f.recordedOrigin(path)
	for _, part := range f.origins {
		isBelow := len(part.path) > len(path) && slices.Equal(part.path[:len(path)], path)
		if isBelow && (part.origin == OriginPiped || origin == OriginCommandLine) {
			origin = part.origin
		}
	}
	return origin
}

// recordedOrigin returns the origin recorded last for a part, or for a part it is in.
func (f *Flag[T]) recordedOrigin(path []string) Origin {
	for _, part := range slices.Backward(f.origins) {
		if len(part.path) <= len(path) && slices.Equal(part.path, path[:len(part.path)]) {
			return part.origin
		}
	}
	return OriginUnknown
}

// recordOrigin notes where the whole value came from.
func (f *Flag[T]) recordOrigin(origin Origin) {
	f.origins = []partOrigin{{origin: origin}}
}

// recordPartOrigin notes where one part of the value came from, when it differs from what it is in.
func (f *Flag[T]) recordPartOrigin(origin Origin, path ...string) {
	if f.recordedOrigin(path) != origin {
		f.origins = append(f.origins, partOrigin{path: path, origin: origin})
	}
}

// holdsPart tells whether a value has a part at path.
func holdsPart(value any, path []string) bool {
	for _, key := range path {
		if object, isObject := value.(map[string]any); isObject {
			field, ok := object[key]
			if !ok {
				return false
			}
			value = field
			continue
		}
		list := reflect.ValueOf(value)
		position, err := strconv.Atoi(key)
		if list.Kind() != reflect.Slice || err != nil || strconv.Itoa(position) != key ||
			position < 0 || position >= list.Len() {
			return false
		}
		value = list.Index(position).Interface()
	}
	return true
}

// sendsToRequest tells whether the flag has a place in the request.
func (f *Flag[T]) sendsToRequest() bool {
	return f.BodyPath != "" || f.BodyRoot || f.PathParam != "" || f.QueryPath != "" || f.HeaderPath != ""
}

// PreParse resets the value to the default and validates it; urfave/cli calls it before parsing.
func (f *Flag[T]) PreParse() error {
	f.value = &flagValue[T]{held: f.Default}
	f.recordOrigin(OriginDefault)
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
		f.recordOrigin(OriginEnvironment)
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
	startsList := isSliceType(f.valueType()) && !f.hasBeenSet
	if current, ok := f.value.(*flagValue[T]); ok && !startsList {
		next = *current
	}
	if isSliceType(f.valueType()) && f.Nullable {
		if err := setNullableList(&next, raw, startsList); err != nil {
			return err
		}
	} else if err := next.Set(raw); err != nil {
		return err
	}
	if f.Validator != nil {
		if err := f.Validator(next.held); err != nil {
			return err
		}
	}
	f.value = &next
	if isSliceType(f.valueType()) && !startsList {
		f.recordPartOrigin(OriginCommandLine, strconv.Itoa(reflect.ValueOf(next.held).Len()-1))
	} else {
		f.recordOrigin(OriginCommandLine)
	}
	f.hasBeenSet = true
	return nil
}

// errNullList says a list was given as null and with elements.
var errNullList = errors.New(`null is the whole list, so it cannot be given with elements; write "null", ` +
	"with its quotes, for the text")

// setNullableList parses one use of a list flag that may be null. isFirst tells whether it is the first use.
func setNullableList[T FlagValue](list *flagValue[T], raw string, isFirst bool) error {
	elementType := reflect.TypeFor[T]().Elem()
	switch {
	case isFirst && raw == "null":
		*list = flagValue[T]{}
		return nil
	case !isFirst && reflect.ValueOf(list.held).IsNil(), raw == "null" && !isKind(elementType, reflect.Interface):
		return errNullList
	case raw == `"null"` && isKind(elementType, reflect.String):
		raw = "null"
	}
	return list.Set(raw)
}

// holdsNull tells whether the flag can hold null.
func (f *Flag[T]) holdsNull() bool { return f.Nullable || canHoldNull(f.valueType()) }

// setPiped sets the flag to a decoded piped value, counting one use for each element of a list. On an
// error the flag is unchanged.
func (f *Flag[T]) setPiped(pipedValue any) error {
	var converted T
	if pipedValue != nil || !f.holdsNull() {
		var err error
		if converted, err = convertPiped[T](pipedValue); err != nil {
			return err
		}
	}
	if f.Validator != nil {
		if err := f.Validator(converted); err != nil {
			return err
		}
	}
	uses := 1
	if isSliceType(f.valueType()) && pipedValue != nil {
		uses = reflect.ValueOf(converted).Len()
	}
	f.value = &flagValue[T]{held: converted}
	f.recordOrigin(OriginPiped)
	f.count += uses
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

// isGiven tells whether the command line, another source or piped data set the flag.
func (f *Flag[T]) isGiven() bool { return f.hasBeenSet }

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

// GetUsage returns the flag's help text: whether it is required, what it is, and its allowed values.
func (f *Flag[T]) GetUsage() string {
	requirement := ""
	if f.IsRequiredAsFlagOrStdin() {
		requirement = "(required)"
	}
	return describeUsage(requirement, f.Usage, f.AllowedValues, isSliceType(f.valueType()))
}

// GetDefaultText returns the default shown in help.
func (f *Flag[T]) GetDefaultText() string { return f.DefaultText }

// GetEnvVars returns the environment variables the flag can read its value from.
func (f *Flag[T]) GetEnvVars() []string { return f.Sources.EnvKeys() }

// IsDefaultVisible tells whether help shows the default. The default of a request flag is sent only when it
// is a constant, so help shows no other.
func (f *Flag[T]) IsDefaultVisible() bool {
	return !f.HideDefault && (f.Const || !f.sendsToRequest())
}

// Count returns how many times Set was called.
func (f *Flag[T]) Count() int { return f.count }

// GetValue renders the current value for help. The man page asks for it with nothing parsed, when a constant
// has its value already.
func (f *Flag[T]) GetValue() string {
	if f.value == nil {
		if !f.Const {
			return ""
		}
		return (&flagValue[T]{held: f.Default}).String()
	}
	return f.value.String()
}

// TypeName names the value's kind in help: `string`, `int`, `float`, `boolean`, `date`, `datetime`,
// `time`, `object` or `any`; a list names its element.
func (f *Flag[T]) TypeName() string {
	return describeType(reflect.TypeOf(f.Default))
}

// IsMultiValueFlag is true for a list, which each use adds an element to. A second use of an object replaces it.
func (f *Flag[T]) IsMultiValueFlag() bool { return isSliceType(f.valueType()) }

// IsBoolFlag is true only for a plain boolean: `*bool` needs an explicit `true`, `false` or `null`.
func (f *Flag[T]) IsBoolFlag() bool {
	_, isBool := any(f.Default).(bool)
	return isBool
}

// SetInnerField sets one field of the flag's object, or of the last object of its list, and marks the
// flag set; an inner flag calls it, with the origin of the field's value. A flag that was never prepared
// starts from an empty value.
func (f *Flag[T]) SetInnerField(field string, fieldValue any, origin Origin) {
	holder, ok := f.value.(*flagValue[T])
	if !ok {
		holder = &flagValue[T]{}
		f.value = holder
	}
	holder.setInnerField(field, fieldValue, false)
	f.hasBeenSet = true
	f.recordPartOrigin(origin, holder.innerFieldPath(field)...)
}

// innerField returns a field of the flag's object, or of the last object of its list, and whether something
// but the flag's default gave it.
func (f *Flag[T]) innerField(field string) (any, bool) {
	holder, ok := f.value.(*flagValue[T])
	if !ok || !f.hasBeenSet {
		return nil, false
	}
	object, _ := holder.lastObject().(map[string]any)
	held, isHeld := object[field]
	return held, isHeld
}

// growInnerList replaces the list a field of the flag's object, or of the last object of its list, holds with
// one that has a further element at its end, and records the origin of that element.
func (f *Flag[T]) growInnerList(field string, list any, origin Origin) {
	holder := f.value.(*flagValue[T])
	holder.setInnerField(field, list, true)
	last := strconv.Itoa(reflect.ValueOf(list).Len() - 1)
	f.recordPartOrigin(origin, append(holder.innerFieldPath(field), last)...)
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
	SetInnerField(field string, fieldValue any, origin Origin)
}

// innerListHolder is a flag whose object value holds a list an inner flag adds elements to.
type innerListHolder interface {
	innerField(field string) (any, bool)
	growInnerList(field string, list any, origin Origin)
}

// InnerFieldSeeder is a flag that can prepare an untyped value before an inner field is set on it.
type InnerFieldSeeder interface {
	SeedInnerCollection(isArrayOfObjects bool)
}

// IsGiven tells whether anything but its own default set a flag. A constant counts as set, but not as given
// until something overrides it.
func IsGiven(flag cli.Flag) bool {
	if known, ok := flag.(interface{ isGiven() bool }); ok {
		return known.isGiven()
	}
	return flag.IsSet()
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
// for each element. A piped value keeps the type it was decoded with: its strings are never parsed again,
// and a value of another type than the flag's is an error unless converting it loses nothing.
func ApplyStdinDataToFlags(cmd *cli.Command, data map[string]any) error {
	for _, flag := range cmd.Flags {
		target, ok := flag.(pipedFlag)
		if !ok || IsGiven(target) {
			continue
		}
		pipedValue, found := findPipedValue(target, data)
		if !found {
			continue
		}
		if err := target.setPiped(pipedValue); err != nil {
			return fmt.Errorf("piped value for --%s is not valid: %w", target.Names()[0], err)
		}
	}
	return nil
}

// pipedFlag is a flag that takes a decoded piped value.
type pipedFlag interface {
	cli.Flag
	holdsNull() bool
	setPiped(pipedValue any) error
}

// convertPiped converts a decoded piped value to the flag type T.
func convertPiped[T FlagValue](pipedValue any) (T, error) {
	var typed T
	converted, err := convertToType(pipedValue, reflect.TypeFor[T]())
	if err == nil {
		reflect.ValueOf(&typed).Elem().Set(converted)
	}
	return typed, err
}

// convertToType converts a decoded piped value to a flag's type. An untyped flag takes any value as it
// is, and a list flag takes a value that is not a list as its only element.
func convertToType(pipedValue any, target reflect.Type) (reflect.Value, error) {
	if pipedValue == nil {
		if canHoldNull(target) {
			return reflect.Zero(target), nil
		}
		return reflect.Value{}, wrongTypeError(pipedValue, target)
	}
	switch target.Kind() {
	case reflect.Interface:
		return reflect.ValueOf(pipedValue), nil
	case reflect.Pointer:
		pointed, err := convertToType(pipedValue, target.Elem())
		if err != nil {
			return reflect.Value{}, err
		}
		pointer := reflect.New(target.Elem())
		pointer.Elem().Set(pointed)
		return pointer, nil
	case reflect.Slice:
		return convertToList(pipedValue, target)
	}
	converted, err := convertToSingle(pipedValue, target)
	return reflect.ValueOf(converted), err
}

// convertToList converts a piped list element by element. An error names the element's position, counted
// from 1.
func convertToList(pipedValue any, listType reflect.Type) (reflect.Value, error) {
	elements := reflect.ValueOf(pipedValue)
	if elements.Kind() != reflect.Slice {
		only, err := convertToType(pipedValue, listType.Elem())
		if err != nil {
			return reflect.Value{}, err
		}
		return reflect.Append(reflect.MakeSlice(listType, 0, 1), only), nil
	}
	list := reflect.MakeSlice(listType, elements.Len(), elements.Len())
	for index := range elements.Len() {
		converted, err := convertToType(elements.Index(index).Interface(), listType.Elem())
		if err != nil {
			return reflect.Value{}, fmt.Errorf("element %d: %w", index+1, err)
		}
		list.Index(index).Set(converted)
	}
	return list, nil
}

// convertToSingle converts a piped value to an object, boolean, number, text, date or time.
func convertToSingle(pipedValue any, target reflect.Type) (any, error) {
	if reflect.TypeOf(pipedValue) == target {
		return pipedValue, nil
	}
	text, isText := pipedValue.(string)
	number, isInteger := toNumber(pipedValue)
	switch {
	case isText:
		if moment, err := parseTemporal(reflect.Zero(target).Interface(), text); err != errNotScalar {
			return moment, err
		}
	case number != nil && target == reflect.TypeFor[NumberValue]():
		if encoded, err := json.Marshal(pipedValue); err == nil {
			return NumberValue(encoded), nil
		}
	case number != nil && target == reflect.TypeFor[int64]():
		if whole, accuracy := number.Int64(); accuracy == big.Exact {
			return whole, nil
		}
		return nil, fmt.Errorf("%v is not a whole number of 64 bits", pipedValue)
	case number != nil && target == reflect.TypeFor[float64]():
		return parseFloat(fmt.Sprint(pipedValue))
	case isInteger && target == reflect.TypeFor[string]():
		return fmt.Sprint(pipedValue), nil
	}
	return nil, wrongTypeError(pipedValue, target)
}

// toNumber returns a decoded number exactly, and whether it was decoded as an integer. It returns nil for
// any other value and for NaN.
func toNumber(pipedValue any) (*big.Float, bool) {
	if text, ok := pipedValue.(json.Number); ok {
		// Four bits hold any decimal digit, and 64 more any integer an exponent makes of them.
		parsed, _, err := big.ParseFloat(text.String(), 10, uint(4*len(text)+64), big.ToNearestEven)
		if err != nil {
			return nil, false
		}
		return parsed, isWholeText(text)
	}
	number := reflect.ValueOf(pipedValue)
	switch {
	case number.CanInt():
		return new(big.Float).SetInt64(number.Int()), true
	case number.CanUint():
		return new(big.Float).SetUint64(number.Uint()), true
	case number.CanFloat() && !math.IsNaN(number.Float()):
		return big.NewFloat(number.Float()), false
	}
	return nil, false
}

// isWholeText tells whether a number is written as a whole one, with neither a fraction nor an exponent.
func isWholeText(number json.Number) bool {
	return !strings.ContainsAny(number.String(), ".eE")
}

// wrongTypeError says which type a flag needs and which kind of value was piped.
func wrongTypeError(pipedValue any, target reflect.Type) error {
	given, hint := "null", ""
	value := reflect.ValueOf(pipedValue)
	number, isNumberText := pipedValue.(json.Number)
	switch {
	case isNumberText && isWholeText(number):
		given = fmt.Sprintf("int %v", pipedValue)
	case value.Kind() == reflect.Slice:
		given = "a list"
	case value.Kind() == reflect.Map:
		given = "an object"
	case value.Kind() == reflect.String && !isNumberText:
		given = "a string"
	case value.IsValid():
		given = fmt.Sprintf("%s %v", describeType(value.Type()), pipedValue)
		if target.Kind() == reflect.String {
			hint = "; put it in quotes to send it as text"
		}
	}
	return fmt.Errorf("the type %s is needed, but %s is given%s", describeType(target), given, hint)
}

// findPipedValue finds a flag's value in piped data. A null the flag cannot hold is not a value.
func findPipedValue(flag pipedFlag, data map[string]any) (any, bool) {
	allowNull := flag.holdsNull()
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
// flag set to null holds every field: the user asked for no object at all. So does one set to a list or
// a scalar, unless piped data made it.
func outerHoldsField(inner HasOuterFlag) bool {
	outer := inner.GetOuterFlag()
	if !IsGiven(outer) {
		return false
	}
	outerValue := outer.Get()
	object, isObject := outerValue.(map[string]any)
	if outerValue == nil || (isObject && object == nil) {
		return true
	}
	if origin, ok := outer.(HasOrigin); !isObject && (!ok || origin.OriginOf() != OriginPiped) {
		return true
	}
	_, held := lookupFirst(object, append([]string{inner.GetInnerField()}, inner.GetDataAliases()...), true)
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
	case reflect.TypeFor[NumberValue]():
		return parseValue[NumberValue](raw)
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

// lastObject returns the held value, or the last element of a held list, nil when it is empty.
func (v *flagValue[T]) lastObject() any {
	held := reflect.ValueOf(v.held)
	if held.Kind() != reflect.Slice {
		return v.held
	}
	if held.Len() == 0 {
		return nil
	}
	return held.Index(held.Len() - 1).Interface()
}

// innerFieldPath returns the path of a field of the held object, or of the last object of a held list.
func (v *flagValue[T]) innerFieldPath(field string) []string {
	if held := reflect.ValueOf(v.held); held.Kind() == reflect.Slice && held.Len() > 0 {
		return []string{strconv.Itoa(held.Len() - 1), field}
	}
	return []string{field}
}

// setInnerField sets one field of the held object, or of the last object of a held list; any other value
// stays as it is. The object is copied first, so a flag's Default never changes. A field the last object
// already has starts a new object, unless replaces is true.
func (v *flagValue[T]) setInnerField(field string, fieldValue any, replaces bool) {
	var updated any
	switch held := any(v.held).(type) {
	case map[string]any:
		updated = withField(held, field, fieldValue)
	case []map[string]any:
		updated = withFieldOnLast(held, field, fieldValue, replaces)
	case []any:
		if !holdsOnlyObjects(held) {
			return
		}
		updated = withFieldOnLast(held, field, fieldValue, replaces)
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
// object at the end when there is no last object, or it already has the field and replaces is false.
func withFieldOnLast[E any](objects []E, field string, fieldValue any, replaces bool) []E {
	copied := slices.Clone(objects)
	if last := len(copied) - 1; last >= 0 {
		object, _ := any(copied[last]).(map[string]any)
		if _, taken := object[field]; object != nil && (replaces || !taken) {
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

// parseValue parses one command-line value as T. Integers accept Go's prefixes (`0x`), other numbers are
// written as in JSON, dates and times accept several layouts, and `null` is nil for a nullable or object value. Any other type is read as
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
	case *string, *int64, *NumberValue, *bool, *DateValue, *DateTimeValue, *TimeValue, map[string]any:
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
	case NumberValue:
		return parseNumber(raw)
	case *NumberValue:
		return pointerTo(parseNumber(raw))
	case float64:
		return parseFloat(raw)
	case bool:
		return strconv.ParseBool(raw)
	case *bool:
		return pointerTo(strconv.ParseBool(raw))
	}
	return parseTemporal(zero, raw)
}

// jsonNumber matches a number as JSON writes it.
var jsonNumber = regexp.MustCompile(`^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][-+]?[0-9]+)?$`)

// parseNumber returns the text of a JSON number as it is.
func parseNumber(raw string) (NumberValue, error) {
	if !jsonNumber.MatchString(raw) {
		return "", errors.New("not a number: write it as in JSON, such as 12, -0.5 or 1e6")
	}
	return NumberValue(raw), nil
}

// parseFloat parses a JSON number for a parameter the SDK takes as a float64, such as a path parameter. It
// refuses a number the float cannot hold.
func parseFloat(raw string) (float64, error) {
	if _, err := parseNumber(raw); err != nil {
		return 0, err
	}
	float, err := strconv.ParseFloat(raw, 64)
	if err != nil || significantDigits(raw) != significantDigits(strconv.FormatFloat(float, 'e', -1, 64)) {
		return 0, fmt.Errorf("%s has too many digits for this parameter", raw)
	}
	return float, nil
}

// significantDigits returns the digits of a JSON number without its sign, exponent, and zeros at either end.
func significantDigits(number string) string {
	mantissa, _, _ := strings.Cut(strings.ToLower(number), "e")
	return strings.Trim(strings.NewReplacer("-", "", ".", "").Replace(mantissa), "0")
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
	err := DecodeYAML([]byte(raw), &decoded)
	if err == nil {
		return any(decoded), nil
	}
	if isPlainWord(raw) {
		return raw, nil
	}
	return nil, fmt.Errorf("not valid YAML or JSON: %w", err)
}

// plainWord matches letters, digits, `_`, `-`, `.` and `=` alone.
var plainWord = regexp.MustCompile(`^[\p{L}\p{Nd}_.=-]+$`)

// isPlainWord tells whether text that is not YAML is still plainly one word, so it is kept as a string.
func isPlainWord(text string) bool {
	return plainWord.MatchString(text)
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
	case reflect.TypeFor[NumberValue]():
		return "float"
	}
	switch valueType.Kind() {
	case reflect.Pointer, reflect.Slice:
		return describeType(valueType.Elem())
	case reflect.Map:
		return "object"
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

// NumberValue is a number flag value: the number exactly as it was typed, sent with all its digits.
type NumberValue = json.Number

// DateValue is a date flag value, normalised to `2006-01-02`.
type DateValue string

// DateTimeValue is a date-time flag value, normalised to RFC 3339, with any fraction of a second.
type DateTimeValue string

// TimeValue is a time-of-day flag value, normalised to `15:04:05`, with any fraction and offset it has.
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

// parseWithLayouts reads text in the first of several time layouts that accepts it, the same way in every
// time zone the machine may be in. The error shows the accepted layouts, which are written as example
// values.
func parseWithLayouts(text string, layouts []string) (time.Time, error) {
	for _, layout := range layouts {
		if parsed, err := time.ParseInLocation(layout, text, time.UTC); err == nil {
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

// Parse reads a date-time in any accepted layout. A zone name other than UTC or GMT is an error, because
// one name can stand for several offsets.
func (d *DateTimeValue) Parse(text string) error {
	parsed, err := parseWithLayouts(text, dateTimeLayouts)
	if err != nil {
		return fmt.Errorf("not a date-time: %w", err)
	}
	// An offset such as -05:00 has no name here; GMT may carry its own, as in GMT+3.
	if zone, _ := parsed.Zone(); zone != "" && zone != "UTC" && !strings.HasPrefix(zone, "GMT") {
		return fmt.Errorf("the time zone %s is ambiguous: write its offset instead, such as "+
			"2006-01-02T15:04:05-05:00", zone)
	}
	*d = DateTimeValue(parsed.Format(time.RFC3339Nano))
	return nil
}

// Parse reads a time of day in any accepted layout. A text already in the normal form stays as it is.
func (t *TimeValue) Parse(text string) error {
	if _, err := parseWithLayouts(text, []string{"15:04:05", "15:04:05Z07:00"}); err == nil {
		*t = TimeValue(text)
		return nil
	}
	parsed, err := parseWithLayouts(text, timeLayouts)
	if err != nil {
		return fmt.Errorf("not a time of day: %w", err)
	}
	*t = TimeValue(parsed.Format("15:04:05"))
	return nil
}
