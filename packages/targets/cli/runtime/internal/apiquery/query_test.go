package apiquery

import (
	"net/url"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// encodeQuery encodes {"query": value} and returns the unescaped query string.
func encodeQuery(t *testing.T, value any, settings QuerySettings) string {
	t.Helper()
	values, err := MarshalWithSettings(map[string]any{"query": value}, settings)
	require.NoError(t, err)
	decoded, err := url.QueryUnescape(values.Encode())
	require.NoError(t, err)
	return decoded
}

func TestScalars(t *testing.T) {
	var nilPointer *string
	for _, tc := range []struct {
		name  string
		value any
		want  string
	}{
		{"null", nil, "query="},
		{"nil pointer", nilPointer, "query="},
		{"string", "hello world", "query=hello world"},
		{"int", 42, "query=42"},
		{"uint", uint8(7), "query=7"},
		{"float", 3.14, "query=3.14"},
		{"bool", true, "query=true"},
		{"pointer", new(int64), "query=0"},
	} {
		assert.Equal(t, tc.want, encodeQuery(t, tc.value, QuerySettings{}), tc.name)
	}
}

func TestArrayFormats(t *testing.T) {
	list := []any{10, 20, 30}
	for _, tc := range []struct {
		format ArrayQueryFormat
		want   string
	}{
		{ArrayQueryFormatComma, "query=10,20,30"},
		{ArrayQueryFormatRepeat, "query=10&query=20&query=30"},
		{ArrayQueryFormatIndices, "query[0]=10&query[1]=20&query[2]=30"},
		{ArrayQueryFormatBrackets, "query[]=10&query[]=20&query[]=30"},
	} {
		assert.Equal(t, tc.want, encodeQuery(t, list, QuerySettings{ArrayFormat: tc.format}))
	}
	assert.Equal(t, "query=", encodeQuery(t, []any{}, QuerySettings{}))
	assert.Equal(t, "query=", encodeQuery(t, []string(nil), QuerySettings{}))
}

func TestNestedFormats(t *testing.T) {
	object := map[string]any{"b": 2, "a": map[string]any{"c": "x"}}
	assert.Equal(t, "query[a][c]=x&query[b]=2",
		encodeQuery(t, object, QuerySettings{NestedFormat: NestedQueryFormatBrackets}))
	assert.Equal(t, "query.a.c=x&query.b=2",
		encodeQuery(t, object, QuerySettings{NestedFormat: NestedQueryFormatDots}))
}

func TestListsOfObjects(t *testing.T) {
	list := []any{map[string]any{"id": 1}, map[string]any{"id": 2}}
	assert.Equal(t, "query[0][id]=1&query[1][id]=2",
		encodeQuery(t, list, QuerySettings{ArrayFormat: ArrayQueryFormatIndices}))
}

func TestMarshalUsesBracketsAndCommas(t *testing.T) {
	values, err := Marshal(map[string]any{"ids": []string{"a", "b"}, "page": map[string]any{"size": 5}})
	require.NoError(t, err)
	assert.Equal(t, url.Values{"ids": {"a,b"}, "page[size]": {"5"}}, values)
}

func TestNilValueEncodesNothing(t *testing.T) {
	values, err := Marshal(nil)
	require.NoError(t, err)
	assert.Nil(t, values)
}

func TestUnknownArrayFormatIsAnError(t *testing.T) {
	_, err := MarshalWithSettings(map[string]any{"q": []int{1}}, QuerySettings{ArrayFormat: 99})
	assert.Error(t, err)
}

func TestCommaListsFlattenTheirElements(t *testing.T) {
	list := []any{nil, map[string]any{"b": 2, "a": 1}, []any{"x", "y"}}
	assert.Equal(t, "query=,1,2,x,y", encodeQuery(t, list, QuerySettings{}))
}

func TestRepeatedKeysKeepTheirOrder(t *testing.T) {
	values, err := MarshalWithSettings(map[string]any{"q": []string{"b", "a"}},
		QuerySettings{ArrayFormat: ArrayQueryFormatRepeat})
	require.NoError(t, err)
	assert.Equal(t, url.Values{"q": {"b", "a"}}, values)
}

func TestTypedNilValuesEncodeNothing(t *testing.T) {
	for _, value := range []any{map[string]any(nil), (*map[string]any)(nil)} {
		values, err := Marshal(value)
		require.NoError(t, err)
		assert.Nil(t, values)
	}
}
