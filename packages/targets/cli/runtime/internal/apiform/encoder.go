package apiform

import (
	"fmt"
	"io"
	"mime/multipart"
	"net/textproto"
	"path/filepath"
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

// encode writes one value under a field name. A reader becomes a file part; a nil value, a nil reader
// included, is an empty field.
func (e encoder) encode(name string, value reflect.Value) error {
	for value.Kind() == reflect.Interface {
		value = value.Elem()
	}
	if !value.IsValid() {
		return e.writer.WriteField(name, "")
	}
	if value.Type().Implements(readerType) {
		if isNilReader(value) {
			return e.writer.WriteField(name, "")
		}
		return e.encodeFile(name, value.Interface().(io.Reader))
	}
	switch value.Kind() {
	case reflect.Pointer:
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

// isNilReader tells whether a reader of any kind is nil.
func isNilReader(reader reflect.Value) bool {
	switch reader.Kind() {
	case reflect.Chan, reflect.Func, reflect.Map, reflect.Pointer, reflect.Slice:
		return reader.IsNil()
	}
	return false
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

// encodeCommaList writes a list of scalars as one field, joined by commas; a nil element is an empty
// text. An element that is not a scalar is an error.
func (e encoder) encodeCommaList(name string, value reflect.Value) error {
	texts := make([]string, value.Len())
	for index := range texts {
		element := value.Index(index)
		for element.Kind() == reflect.Pointer || element.Kind() == reflect.Interface {
			element = element.Elem()
		}
		if !element.IsValid() {
			continue
		}
		text, err := formatScalar(element)
		if err != nil {
			return fmt.Errorf("element %d of the comma-separated field %q: %w", index, name, err)
		}
		texts[index] = text
	}
	return e.writer.WriteField(name, strings.Join(texts, ","))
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

// Defaults of a file part whose reader does not describe itself.
const (
	defaultFileName    = "anonymous_file"
	defaultContentType = "application/octet-stream"
)

// parameterEscaper makes a name safe inside a quoted part-header parameter, line breaks included.
var parameterEscaper = strings.NewReplacer(`\`, `\\`, `"`, `\"`, "\r", "%0D", "\n", "%0A")

// lineBreakEscaper keeps a content type on its own header line.
var lineBreakEscaper = strings.NewReplacer("\r", "%0D", "\n", "%0A")

// encodeFile streams a reader as a file part, with the reader's own file name and content type when it
// has them.
func (e encoder) encodeFile(name string, reader io.Reader) error {
	header := textproto.MIMEHeader{}
	header.Set("Content-Disposition", fmt.Sprintf(`form-data; name="%s"; filename="%s"`,
		parameterEscaper.Replace(name), parameterEscaper.Replace(resolveFileName(reader))))
	header.Set("Content-Type", lineBreakEscaper.Replace(resolveContentType(reader)))
	part, err := e.writer.CreatePart(header)
	if err != nil {
		return err
	}
	_, err = io.Copy(part, reader)
	return err
}

// resolveFileName returns the file name a reader is sent under: the one it declares, else the last
// element of its path, so that the local folder of an opened file is never sent.
func resolveFileName(reader io.Reader) string {
	if declared, ok := reader.(interface{ Filename() string }); ok {
		return declared.Filename()
	}
	opened, ok := reader.(interface{ Name() string })
	if !ok || opened.Name() == "" {
		return defaultFileName
	}
	return filepath.Base(opened.Name())
}

// resolveContentType returns the content type a reader declares, else the one of plain bytes.
func resolveContentType(reader io.Reader) string {
	if declared, ok := reader.(interface{ ContentType() string }); ok {
		return declared.ContentType()
	}
	return defaultContentType
}
