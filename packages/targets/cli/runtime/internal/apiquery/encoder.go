package apiquery

import (
	"fmt"
	"reflect"
	"slices"
	"strconv"
	"strings"
)

// pair is one encoded query key and value.
type pair struct {
	key   string
	value string
}

// encoder writes values as query pairs under its settings.
type encoder struct {
	settings QuerySettings
}

// encode writes one value under a key. A nil pointer or interface is an empty value; an unsupported
// kind (a function, a channel) writes nothing.
func (e encoder) encode(key string, value reflect.Value) ([]pair, error) {
	switch value.Kind() {
	case reflect.Pointer, reflect.Interface:
		if value.IsNil() {
			return []pair{{key, ""}}, nil
		}
		return e.encode(key, value.Elem())
	case reflect.Slice, reflect.Array:
		return e.encodeList(key, value)
	case reflect.Map:
		return e.encodeObject(key, value)
	}
	return encodeScalar(key, value), nil
}

// encodeObject writes each entry of a map under its nested key, in key order.
func (e encoder) encodeObject(key string, value reflect.Value) ([]pair, error) {
	entries := value.MapKeys()
	slices.SortFunc(entries, func(left, right reflect.Value) int {
		return strings.Compare(fmt.Sprint(left.Interface()), fmt.Sprint(right.Interface()))
	})
	var pairs []pair
	for _, entry := range entries {
		encoded, err := e.encode(e.nestedKey(key, fmt.Sprint(entry.Interface())), value.MapIndex(entry))
		if err != nil {
			return nil, err
		}
		pairs = append(pairs, encoded...)
	}
	return pairs, nil
}

// nestedKey keys a field of an object, at the top level by its own name.
func (e encoder) nestedKey(outer string, field string) string {
	if outer == "" {
		return field
	}
	if e.settings.NestedFormat == NestedQueryFormatDots {
		return outer + "." + field
	}
	return outer + "[" + field + "]"
}

// encodeList writes a list in the settings' array format.
func (e encoder) encodeList(key string, value reflect.Value) ([]pair, error) {
	if e.settings.ArrayFormat == ArrayQueryFormatComma {
		return e.encodeCommaList(key, value)
	}
	var pairs []pair
	for index := range value.Len() {
		elementKey, err := e.elementKey(key, index)
		if err != nil {
			return nil, err
		}
		encoded, err := e.encode(elementKey, value.Index(index))
		if err != nil {
			return nil, err
		}
		pairs = append(pairs, encoded...)
	}
	return pairs, nil
}

// encodeCommaList writes a list under one key, its elements' values joined by commas. An element that
// encodes to several values, such as an object, adds each of them.
func (e encoder) encodeCommaList(key string, value reflect.Value) ([]pair, error) {
	var texts []string
	for index := range value.Len() {
		encoded, err := e.encode(key, value.Index(index))
		if err != nil {
			return nil, err
		}
		for _, element := range encoded {
			texts = append(texts, element.value)
		}
	}
	return []pair{{key, strings.Join(texts, ",")}}, nil
}

// elementKey keys one element of a list written as repeated, indexed or bracketed keys.
func (e encoder) elementKey(key string, index int) (string, error) {
	switch e.settings.ArrayFormat {
	case ArrayQueryFormatRepeat:
		return key, nil
	case ArrayQueryFormatIndices:
		return key + "[" + strconv.Itoa(index) + "]", nil
	case ArrayQueryFormatBrackets:
		return key + "[]", nil
	}
	return "", fmt.Errorf("apiquery: unknown array format %d", e.settings.ArrayFormat)
}

// encodeScalar writes a string, boolean or number; any other kind writes nothing.
func encodeScalar(key string, value reflect.Value) []pair {
	switch value.Kind() {
	case reflect.String:
		return []pair{{key, value.String()}}
	case reflect.Bool:
		return []pair{{key, strconv.FormatBool(value.Bool())}}
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return []pair{{key, strconv.FormatInt(value.Int(), 10)}}
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		return []pair{{key, strconv.FormatUint(value.Uint(), 10)}}
	case reflect.Float32, reflect.Float64:
		return []pair{{key, strconv.FormatFloat(value.Float(), 'f', -1, 64)}}
	}
	return nil
}
