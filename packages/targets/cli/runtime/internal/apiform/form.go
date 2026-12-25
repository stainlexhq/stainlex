// Package apiform encodes a generated CLI's multipart request bodies: a map of fields whose values
// may hold readers (files, stdin), which are streamed as file parts.
package apiform

// Marshaler is a value that encodes itself as a multipart body, returning the body and its content
// type.
type Marshaler interface {
	MarshalMultipart() ([]byte, string, error)
}

// FormFormat says how a list field is written.
type FormFormat int

const (
	// FormatRepeat repeats the field name for each element.
	FormatRepeat FormFormat = iota
	// FormatComma joins scalar elements with commas in one field.
	FormatComma
	// FormatBrackets names each element `field[]`.
	FormatBrackets
	// FormatIndicesDots names each element `field.0`, `field.1`.
	FormatIndicesDots
	// FormatIndicesBrackets names each element `field[0]`, `field[1]`.
	FormatIndicesBrackets
)
