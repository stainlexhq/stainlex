package requestflag

import (
	"errors"
	"fmt"
	"maps"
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
	DataAliases []string // other keys YAML or JSON, piped or typed, may use for the field

	// Required tells help that the object needs the field. Only the API checks it.
	Required bool

	// AllowedValues are the values the API documents for the field, as Flag.AllowedValues.
	AllowedValues []string

	// Nullable lets a list be null, as Flag.Nullable does.
	Nullable bool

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
	_ cli.VisibleFlag                 = (*InnerFlag[any])(nil)
)

// SetOuterFlag links the flag to the one whose value it sets a field on.
func (f *InnerFlag[T]) SetOuterFlag(outer cli.Flag) { f.OuterFlag = outer }

// GetOuterFlag returns the flag whose value this flag sets a field on.
func (f *InnerFlag[T]) GetOuterFlag() cli.Flag { return f.OuterFlag }

// GetInnerField returns the API name of the field the flag sets, which neither its flag name nor its
// data aliases need match.
func (f *InnerFlag[T]) GetInnerField() string { return f.InnerField }

// GetDataAliases returns the other keys piped data may use for the field.
func (f *InnerFlag[T]) GetDataAliases() []string { return f.DataAliases }

// GetAllowedValues returns the values the API documents for the field.
func (f *InnerFlag[T]) GetAllowedValues() []string { return f.AllowedValues }

// valueType returns the type of the field.
func (f *InnerFlag[T]) valueType() reflect.Type { return reflect.TypeFor[T]() }

// PreParse does nothing: the outer flag prepares the value.
func (f *InnerFlag[T]) PreParse() error { return nil }

// PostParse does nothing: an inner flag has no other source.
func (f *InnerFlag[T]) PostParse() error { return nil }

// Set parses raw and stores it as the flag's field of the outer flag's value, which marks the outer flag
// set. A list gains one element per call. On an error the outer flag is unchanged.
func (f *InnerFlag[T]) Set(_ string, raw string) error {
	if isSliceType(f.valueType()) {
		return f.addElement(raw)
	}
	parsed, err := parseValue[T](raw)
	if err != nil {
		return err
	}
	return f.storeField(parsed, OriginCommandLine)
}

// addElement parses raw as one more element of the list the object holds, or of a new list.
func (f *InnerFlag[T]) addElement(raw string) error {
	holder, ok := f.OuterFlag.(innerListHolder)
	if !ok {
		return f.noObjectError()
	}
	held, isHeld := holder.innerField(f.InnerField)
	isFirst := !isHeld || held != nil && !isSliceType(reflect.TypeOf(held))
	var added flagValue[T]
	if !isFirst && held != nil {
		added.held = reflect.MakeSlice(f.valueType(), 0, 1).Interface().(T)
	}
	var err error
	if f.Nullable {
		err = setNullableList(&added, raw, isFirst)
	} else {
		err = added.Set(raw)
	}
	if err != nil {
		return err
	}
	if isFirst {
		return f.storeField(added.held, OriginCommandLine)
	}
	if f.Validator != nil {
		if err := f.Validator(added.held); err != nil {
			return err
		}
	}
	holder.growInnerList(f.InnerField, joinLists(held, added.held), OriginCommandLine)
	return nil
}

// joinLists returns the elements of a list, which may be nil, then those of a typed one: as the typed list
// when both are of its type, else as a list of any values.
func joinLists[T FlagValue](held any, added T) any {
	if held == nil {
		return added
	}
	addedElements := reflect.ValueOf(added)
	if _, isTyped := held.(T); isTyped {
		return reflect.AppendSlice(reflect.ValueOf(held), addedElements).Interface()
	}
	var joined []any
	for _, elements := range []reflect.Value{reflect.ValueOf(held), addedElements} {
		for index := range elements.Len() {
			joined = append(joined, elements.Index(index).Interface())
		}
	}
	return joined
}

// holdsNull tells whether the field can hold null.
func (f *InnerFlag[T]) holdsNull() bool { return f.Nullable || canHoldNull(f.valueType()) }

// setPiped sets the field to a decoded piped value. On an error the outer flag is unchanged.
func (f *InnerFlag[T]) setPiped(pipedValue any) error {
	var converted T
	if pipedValue != nil || !f.holdsNull() {
		var err error
		if converted, err = convertPiped[T](pipedValue); err != nil {
			return err
		}
	}
	return f.storeField(converted, OriginPiped)
}

// storeField validates a parsed value and sets it as the field of the outer flag's value, with its origin.
func (f *InnerFlag[T]) storeField(parsed T, origin Origin) error {
	outer, ok := f.OuterFlag.(SettableInnerField)
	if !ok {
		return f.noObjectError()
	}
	if f.Validator != nil {
		if err := f.Validator(parsed); err != nil {
			return err
		}
	}
	if seeder, ok := f.OuterFlag.(InnerFieldSeeder); ok {
		seeder.SeedInnerCollection(f.OuterIsArrayOfObjects)
	}
	var field any = parsed
	if value := reflect.ValueOf(field); value.Kind() == reflect.Slice && value.IsNil() {
		field = nil
	}
	outer.SetInnerField(f.InnerField, field, origin)
	return nil
}

// noObjectError says the flag has no object to set a field on.
func (f *InnerFlag[T]) noObjectError() error {
	return fmt.Errorf("--%s cannot be used: its outer flag does not hold an object", f.Name)
}

// Get returns the zero value: the value lives on the outer flag.
func (f *InnerFlag[T]) Get() any {
	var zero T
	return zero
}

// IsSet is always false: the outer flag is the one that becomes set.
func (f *InnerFlag[T]) IsSet() bool { return false }

// String renders the flag's line in help.
func (f *InnerFlag[T]) String() string { return cli.FlagStringer(f) }

// Names returns the flag's name, then its aliases.
func (f *InnerFlag[T]) Names() []string { return cli.FlagNames(f.Name, f.Aliases) }

// IsVisible is always true: help, the man page and completion list the fields of an object below it.
func (f *InnerFlag[T]) IsVisible() bool { return true }

// GetUsage returns the flag's help text, as Flag.GetUsage does. A required field is required in its object
// only, which the request may leave out.
func (f *InnerFlag[T]) GetUsage() string {
	requirement := ""
	if f.Required && f.OuterFlag != nil {
		requirement = fmt.Sprintf("(required in --%s)", f.OuterFlag.Names()[0])
	}
	return describeUsage(requirement, f.Usage, f.AllowedValues, isSliceType(f.valueType()))
}

// GetValue returns nothing for help: the value lives on the outer flag.
func (f *InnerFlag[T]) GetValue() string { return "" }

// GetDefaultText returns the default shown in help.
func (f *InnerFlag[T]) GetDefaultText() string { return f.DefaultText }

// GetEnvVars returns none: an inner flag reads no environment variable.
func (f *InnerFlag[T]) GetEnvVars() []string { return nil }

// IsDefaultVisible is always false: only the outer flag has a default.
func (f *InnerFlag[T]) IsDefaultVisible() bool { return false }

// IsMultiValueFlag is true for a list, which each use adds an element to.
func (f *InnerFlag[T]) IsMultiValueFlag() bool { return isSliceType(f.valueType()) }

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

// WithInnerFlags returns a command with inner flags linked to, and listed right after, their outer flags.
// Each key is a name or an alias of an outer flag. It panics when a key names no flag, which only a
// wrongly generated command can cause.
func WithInnerFlags(cmd cli.Command, innerFlags map[string][]HasOuterFlag) cli.Command {
	if len(innerFlags) == 0 {
		return cmd
	}
	unplaced := maps.Clone(innerFlags)
	var flags []cli.Flag
	for _, outer := range cmd.Flags {
		flags = append(flags, outer)
		for _, name := range outer.Names() {
			for _, inner := range unplaced[name] {
				inner.SetOuterFlag(outer)
				flags = append(flags, inner)
			}
			delete(unplaced, name)
		}
	}
	if len(unplaced) > 0 {
		panic(fmt.Sprintf("inner flags name no outer flag: %v", slices.Sorted(maps.Keys(unplaced))))
	}
	cmd.Flags = flags
	return cmd
}

// CheckInnerFlags returns one error naming each inner flag of a command that has no outer flag, or whose
// name does not start with a name of its outer flag and a dot.
func CheckInnerFlags(cmd cli.Command) error {
	var faults []string
	for _, flag := range cmd.Flags {
		inner, ok := flag.(HasOuterFlag)
		if !ok {
			continue
		}
		name := inner.Names()[0]
		if outer := inner.GetOuterFlag(); outer == nil {
			faults = append(faults, fmt.Sprintf("inner flag %s has no outer flag", name))
		} else if !hasOuterPrefix(name, outer.Names()) {
			faults = append(faults, fmt.Sprintf("inner flag %s is not named after its outer flag", name))
		}
	}
	if len(faults) == 0 {
		return nil
	}
	return errors.New(strings.Join(faults, "; "))
}

// hasOuterPrefix tells whether name is `<one of outerNames>.<field>`.
func hasOuterPrefix(name string, outerNames []string) bool {
	return slices.ContainsFunc(outerNames, func(outerName string) bool {
		return strings.HasPrefix(name, outerName+".")
	})
}
