package apiform

import (
	"fmt"
	"io"
	"mime/multipart"
	"reflect"
	"slices"
	"strconv"
	"strings"
)

// Marshal writes a value as multipart fields, repeating the name of a list field.
func Marshal(value any, writer *multipart.Writer) error {
	return MarshalWithSettings(value, writer, FormatRepeat)
}

// MarshalWithSettings writes a value as multipart fields, with list fields in the given format.
// Nested object fields are named `outer.inner`, and objects are written in field-name order.
func MarshalWithSettings(value any, writer *multipart.Writer, arrayFormat FormFormat) error {
	reflected := reflect.ValueOf(value)
	if !reflected.IsValid() {
		return nil
	}
	return encoder{format: arrayFormat, writer: writer}.encode("", reflected)
}

// encoder writes values as multipart fields.
type encoder struct {
	format FormFormat
	writer *multipart.Writer
}

// readerType is io.Reader, which a file field's value implements.
var readerType = reflect.TypeFor[io.Reader]()

// encode writes one value under a field name. A reader becomes a file part; a nil value is an empty
// field.
func (e encoder) encode(name string, value reflect.Value) error {
	if !value.IsValid() {
		return e.writer.WriteField(name, "")
	}
	if value.Type().Implements(readerType) {
		return e.encodeFile(name, value.Interface().(io.Reader))
	}
	switch value.Kind() {
	case reflect.Pointer, reflect.Interface:
		if value.IsNil() {
			return e.writer.WriteField(name, "")
		}
		return e.encode(name, value.Elem())
	case reflect.Slice, reflect.Array:
		return e.encodeList(name, value)
	case reflect.Map:
		return e.encodeObject(name, value)
	}
	text, err := formatScalar(value)
	if err != nil {
		return err
	}
	return e.writer.WriteField(name, text)
}

// formatScalar renders a string, boolean or number as field text.
func formatScalar(value reflect.Value) (string, error) {
	switch value.Kind() {
	case reflect.String:
		return value.String(), nil
	case reflect.Bool:
		return strconv.FormatBool(value.Bool()), nil
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return strconv.FormatInt(value.Int(), 10), nil
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		return strconv.FormatUint(value.Uint(), 10), nil
	case reflect.Float32:
		return strconv.FormatFloat(value.Float(), 'f', -1, 32), nil
	case reflect.Float64:
		return strconv.FormatFloat(value.Float(), 'f', -1, 64), nil
	}
	return "", fmt.Errorf("apiform: cannot encode a %s", value.Type())
}

// encodeObject writes each entry of a string-keyed map as `name.key`, in key order.
func (e encoder) encodeObject(name string, value reflect.Value) error {
	if value.Type().Key().Kind() != reflect.String {
		return fmt.Errorf("apiform: cannot encode a map with %s keys", value.Type().Key())
	}
	prefix := ""
	if name != "" {
		prefix = name + "."
	}
	keys := value.MapKeys()
	slices.SortFunc(keys, func(left, right reflect.Value) int {
		return strings.Compare(left.String(), right.String())
	})
	for _, key := range keys {
		if err := e.encode(prefix+key.String(), value.MapIndex(key)); err != nil {
			return err
		}
	}
	return nil
}

// encodeList writes a list field in the encoder's format.
func (e encoder) encodeList(name string, value reflect.Value) error {
	if e.format == FormatComma {
		return e.encodeCommaList(name, value)
	}
	for index := range value.Len() {
		elementName, err := e.elementName(name, index)
		if err != nil {
			return err
		}
		if err := e.encode(elementName, value.Index(index)); err != nil {
			return err
		}
	}
	return nil
}

// encodeCommaList writes a list of scalars as one field.
func (e encoder) encodeCommaList(name string, value reflect.Value) error {
	panic("not implemented")
}

// elementName names one element of a list written as repeated, bracketed or indexed fields.
func (e encoder) elementName(name string, index int) (string, error) {
	position := strconv.Itoa(index)
	switch e.format {
	case FormatRepeat:
		return name, nil
	case FormatBrackets:
		return name + "[]", nil
	case FormatIndicesDots:
		if name == "" {
			return position, nil
		}
		return name + "." + position, nil
	case FormatIndicesBrackets:
		if name == "" {
			return position, nil
		}
		return name + "[" + position + "]", nil
	}
	return "", fmt.Errorf("apiform: unknown array format %d", e.format)
}

// encodeFile streams a reader as a file part.
func (e encoder) encodeFile(name string, reader io.Reader) error {
	panic("not implemented")
}
