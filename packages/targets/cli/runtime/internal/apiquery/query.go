// Package apiquery encodes a generated CLI's query and header values: nested objects use brackets
// (`a[b]=1`) or dots (`a.b=1`), and lists are joined by commas, repeated, indexed or bracketed, as
// each API's settings say.
package apiquery

import (
	"net/url"
	"reflect"
)

// NestedQueryFormat says how an object nested in a query value is keyed.
type NestedQueryFormat int

const (
	// NestedQueryFormatBrackets keys a nested field as `outer[inner]`.
	NestedQueryFormatBrackets NestedQueryFormat = iota
	// NestedQueryFormatDots keys a nested field as `outer.inner`.
	NestedQueryFormatDots
)

// ArrayQueryFormat says how a list in a query value is written.
type ArrayQueryFormat int

const (
	// ArrayQueryFormatComma joins the elements with commas under one key.
	ArrayQueryFormatComma ArrayQueryFormat = iota
	// ArrayQueryFormatRepeat repeats the key for each element.
	ArrayQueryFormatRepeat
	// ArrayQueryFormatIndices keys each element as `key[0]`, `key[1]`.
	ArrayQueryFormatIndices
	// ArrayQueryFormatBrackets keys each element as `key[]`.
	ArrayQueryFormatBrackets
)

// QuerySettings are an API's query encoding choices.
type QuerySettings struct {
	NestedFormat NestedQueryFormat
	ArrayFormat  ArrayQueryFormat
}

// Queryer is a value that encodes itself as query values.
type Queryer interface {
	URLQuery() (url.Values, error)
}

// MarshalWithSettings encodes a map of parameter names to values as query values, in the settings'
// formats. A nil value encodes to nil.
func MarshalWithSettings(value any, settings QuerySettings) (url.Values, error) {
	root := reflect.ValueOf(value)
	switch root.Kind() {
	case reflect.Invalid:
		return nil, nil
	case reflect.Map, reflect.Pointer, reflect.Slice:
		if root.IsNil() {
			return nil, nil
		}
	}
	pairs, err := encoder{settings: settings}.encode("", root)
	if err != nil {
		return nil, err
	}
	values := url.Values{}
	for _, encoded := range pairs {
		values.Add(encoded.key, encoded.value)
	}
	return values, nil
}

// Marshal encodes a value with the default settings: brackets for objects, commas for lists.
func Marshal(value any) (url.Values, error) {
	return MarshalWithSettings(value, QuerySettings{})
}
