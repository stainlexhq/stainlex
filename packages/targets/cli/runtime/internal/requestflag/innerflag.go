package requestflag

import (
	"reflect"
	"slices"
	"strings"

	"github.com/urfave/cli/v3"
)

// InnerFlag sets one field of another flag's object value: `--filter.path x` sets `path` on the
// value of `--filter`. Inner flags reach one level deep.
type InnerFlag[T FlagValue] struct {
	Name        string        // the flag's name, `<outer>.<field>`
	DefaultText string        // the default shown in help
	Usage       string        // the help text
	Aliases     []string      // other names of the flag
	Validator   func(T) error // checks each value set

	OuterFlag   cli.Flag // the flag whose value this flag sets a field on
	InnerField  string   // the API name of the field
	DataAliases []string // other keys piped YAML or JSON may use for the field

	// OuterIsArrayOfObjects tells an untyped (`Flag[any]`) outer flag to start as a list of objects
	// rather than an object. A typed outer flag ignores it.
	OuterIsArrayOfObjects bool
}

// HasOuterFlag is an inner flag.
type HasOuterFlag interface {
	cli.Flag
	SetOuterFlag(cli.Flag)
	GetOuterFlag() cli.Flag
	GetInnerField() string
	GetDataAliases() []string
}

var (
	_ HasOuterFlag                    = (*InnerFlag[any])(nil)
	_ cli.DocGenerationMultiValueFlag = (*InnerFlag[any])(nil)
)

func (f *InnerFlag[T]) SetOuterFlag(outer cli.Flag) { f.OuterFlag = outer }
func (f *InnerFlag[T]) GetOuterFlag() cli.Flag      { return f.OuterFlag }

// GetInnerField returns the API name of the field the flag sets, which neither its flag name nor its
// data aliases need match.
func (f *InnerFlag[T]) GetInnerField() string { return f.InnerField }

// GetDataAliases returns the other keys piped data may use for the field.
func (f *InnerFlag[T]) GetDataAliases() []string { return f.DataAliases }

func (f *InnerFlag[T]) PreParse() error  { return nil }
func (f *InnerFlag[T]) PostParse() error { return nil }

// Set takes one command-line value for the field.
func (f *InnerFlag[T]) Set(_ string, raw string) error {
	panic("not implemented")
}

// Get returns the zero value: the value lives on the outer flag.
func (f *InnerFlag[T]) Get() any {
	var zero T
	return zero
}

// IsSet is always false: the outer flag is the one that becomes set.
func (f *InnerFlag[T]) IsSet() bool { return false }

func (f *InnerFlag[T]) String() string         { return cli.FlagStringer(f) }
func (f *InnerFlag[T]) Names() []string        { return cli.FlagNames(f.Name, f.Aliases) }
func (f *InnerFlag[T]) GetUsage() string       { return f.Usage }
func (f *InnerFlag[T]) GetValue() string       { return "" }
func (f *InnerFlag[T]) GetDefaultText() string { return f.DefaultText }
func (f *InnerFlag[T]) GetEnvVars() []string   { return nil }
func (f *InnerFlag[T]) IsDefaultVisible() bool { return false }
func (f *InnerFlag[T]) IsMultiValueFlag() bool { return false }

// TakesValue is false only for a plain boolean field.
func (f *InnerFlag[T]) TakesValue() bool { return !f.IsBoolFlag() }

// TypeName names the field's type in help, as Flag.TypeName does.
func (f *InnerFlag[T]) TypeName() string {
	var zero T
	return describeType(reflect.TypeOf(zero))
}

// IsBoolFlag is true for a plain boolean field.
func (f *InnerFlag[T]) IsBoolFlag() bool {
	var zero T
	_, isBool := any(zero).(bool)
	return isBool
}

// WithInnerFlags adds inner flags to a command, keyed by a name of their outer flag.
func WithInnerFlags(cmd cli.Command, innerFlags map[string][]HasOuterFlag) cli.Command {
	panic("not implemented")
}

// CheckInnerFlags reports the inner flags of a command that are declared wrongly.
func CheckInnerFlags(cmd cli.Command) error {
	panic("not implemented")
}

// hasOuterPrefix tells whether name is `<one of outerNames>.<field>`.
func hasOuterPrefix(name string, outerNames []string) bool {
	return slices.ContainsFunc(outerNames, func(outerName string) bool {
		return strings.HasPrefix(name, outerName+".")
	})
}
