package requestflag

import (
	"encoding/json"
	"math"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/urfave/cli/v3"
)

func TestDecodeYAMLKeepsNumbersThatDoNotFit64Bits(t *testing.T) {
	for source, want := range map[string]string{
		`123456789012345678901234567890`:                      `123456789012345678901234567890`,
		`{"a": [-98765432109876543210, 1]}`:                   `{"a": [-98765432109876543210, 1]}`,
		`a: &big +18_446_744_073_709_551_616`:                 `{"a": 18446744073709551616}`,
		`{a: 18446744073709551615, b: 1e5}`:                   `{"a": 18446744073709551615, "b": 100000}`,
		`{a: "123456789012345678901234567890"}`:               `{"a": "123456789012345678901234567890"}`,
		`{a: !!str 123456789012345678901234567890}`:           `{"a": "123456789012345678901234567890"}`,
		`{a: 0x52908400098527886E0F7030069857D21E}`:           `{"a": "0x52908400098527886E0F7030069857D21E"}`,
		`{a: 0012345678901234567890123}`:                      `{"a": "0012345678901234567890123"}`,
		"base: &b {x: 1}\nuse: *b\nmerged:\n  <<: *b\n  y: 2": `{"base": {"x": 1}, "use": {"x": 1}, "merged": {"x": 1, "y": 2}}`,
	} {
		var decoded any
		require.NoError(t, DecodeYAML([]byte(source), &decoded), source)
		encoded, err := json.Marshal(decoded)
		require.NoError(t, err)
		// JSONEq reads numbers as float64, so compare the digits as well.
		assert.JSONEq(t, want, string(encoded), source)
		if strings.Contains(want, "78901234567890") {
			assert.Contains(t, string(encoded), "78901234567890", source)
		}
	}
}

func TestDecodeYAMLKeepsTheDigitsOfEveryJSONNumber(t *testing.T) {
	for _, number := range []string{
		"0.12345678901234567890", "1.10", "-1.10", "1.0", "0.0", "-0", "-0.0", "1e5", "1.50E+3", "1.10e-7", "1e9999",
		"0", "42", "-42", "123456789012345678901234567890.10",
	} {
		for source, want := range map[string]string{
			number:                               number,
			"{a: [" + number + "]}":              `{"a":[` + number + `]}`,
			`{"a":{"b":` + number + "}}":         `{"a":{"b":` + number + `}}`,
			"a: &n " + number + "\nb: *n":        `{"a":` + number + `,"b":` + number + `}`,
			`["` + number + `", ` + number + "]": `["` + number + `",` + number + `]`,
		} {
			var decoded any
			require.NoError(t, DecodeYAML([]byte(source), &decoded), source)
			encoded, err := json.Marshal(decoded)
			require.NoError(t, err, source)
			assert.Equal(t, want, string(encoded), source)
		}
	}
}

func TestDecodeYAMLReadsTheNumbersJSONCannotWriteAsBefore(t *testing.T) {
	for source, want := range map[string]any{
		"0x1F": uint64(31), "0o17": uint64(15), "+5": uint64(5), "1_000": uint64(1000), ".5": 0.5, "+1.5": 1.5,
		".inf": math.Inf(1), "-.inf": math.Inf(-1), "!!str 1.10": "1.10", "!!str 0x1F": "0x1F",
	} {
		var decoded any
		require.NoError(t, DecodeYAML([]byte(source), &decoded), source)
		assert.Equal(t, want, decoded, source)
	}
}

func TestDecodeYAMLReadsOneDocument(t *testing.T) {
	for _, source := range []string{"", "# a comment\n", "a: 1\n---\n", "a: 1\n...\n"} {
		var decoded any
		assert.NoError(t, DecodeYAML([]byte(source), &decoded), source)
	}
	var decoded any
	assert.ErrorIs(t, DecodeYAML([]byte("a: 1\n---\nb: 2\n"), &decoded), ErrManyDocuments)
}

func TestABigPipedNumberFitsOnlyTextAndUntypedFlags(t *testing.T) {
	big := json.Number("123456789012345678901234567890")
	text, err := convertPiped[string](big)
	require.NoError(t, err)
	assert.Equal(t, "123456789012345678901234567890", text)
	_, err = convertPiped[int64](big)
	assert.ErrorContains(t, err, "is not a whole number of 64 bits")
	_, err = convertPiped[bool](big)
	assert.ErrorContains(t, err, "int 123456789012345678901234567890 is given")
}

func TestANullableListTakesNullAsItsOnlyUse(t *testing.T) {
	list := &Flag[[]string]{Name: "tags", BodyPath: "tags", Nullable: true}
	require.NoError(t, list.Set("tags", "null"))
	assert.True(t, list.IsSet())
	assert.Equal(t, []string(nil), list.Get())
	assert.ErrorContains(t, list.Set("tags", "a"), "null is the whole list")

	list = &Flag[[]string]{Name: "tags", BodyPath: "tags", Nullable: true}
	require.NoError(t, list.Set("tags", `"null"`))
	assert.Equal(t, []string{"null"}, list.Get())
	assert.ErrorContains(t, list.Set("tags", "null"), "null is the whole list")

	plain := &Flag[[]string]{Name: "tags", BodyPath: "tags"}
	require.NoError(t, plain.Set("tags", "null"))
	assert.Equal(t, []string{"null"}, plain.Get())

	mixed := &Flag[[]any]{Name: "any", BodyPath: "any", Nullable: true}
	require.NoError(t, mixed.Set("any", "a"))
	require.NoError(t, mixed.Set("any", "null"))
	assert.Equal(t, []any{"a", nil}, mixed.Get())
}

func TestHelpShowsOnlyADefaultThatIsSent(t *testing.T) {
	assert.False(t, (&Flag[int64]{Name: "limit", QueryPath: "limit", Default: 20}).IsDefaultVisible())
	assert.True(t, (&Flag[string]{Name: "kind", BodyPath: "kind", Default: "a", Const: true}).IsDefaultVisible())
	assert.True(t, (&Flag[string]{Name: "level", Default: "info"}).IsDefaultVisible())
	limit := &Flag[int64]{Name: "limit", QueryPath: "limit"}
	require.NoError(t, limit.PreParse())
	assert.NotContains(t, cli.FlagStringer(limit), "default")
}
