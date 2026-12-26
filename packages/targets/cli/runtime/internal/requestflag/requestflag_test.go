package requestflag

import (
	"context"
	"io"
	"math"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/urfave/cli/v3"
)

// runCommand parses args against flags the way a generated command does, and returns the command.
func runCommand(t *testing.T, flags []cli.Flag, args ...string) *cli.Command {
	t.Helper()
	var parsed *cli.Command
	cmd := &cli.Command{
		Name:  "test",
		Flags: flags,
		Action: func(_ context.Context, cmd *cli.Command) error {
			parsed = cmd
			return nil
		},
	}
	require.NoError(t, cmd.Run(context.Background(), append([]string{"test"}, args...)))
	require.NotNil(t, parsed)
	return parsed
}

func TestScalarValues(t *testing.T) {
	text := &Flag[string]{Name: "text"}
	count := &Flag[int64]{Name: "count"}
	ratio := &Flag[NumberValue]{Name: "ratio"}
	enabled := &Flag[bool]{Name: "enabled"}
	runCommand(t, []cli.Flag{text, count, ratio, enabled},
		"--text", "{not yaml", "--count", "0x10", "--ratio", "2.5", "--enabled")

	assert.Equal(t, "{not yaml", text.Get())
	assert.Equal(t, int64(16), count.Get())
	assert.Equal(t, NumberValue("2.5"), ratio.Get())
	assert.Equal(t, true, enabled.Get())
}

func TestScalarParseErrors(t *testing.T) {
	assert.Error(t, (&Flag[int64]{Name: "count"}).Set("count", "ten"))
	assert.Error(t, (&Flag[bool]{Name: "enabled"}).Set("enabled", "maybe"))
}

func TestANumberKeepsTheTextItIsTypedAs(t *testing.T) {
	for _, text := range []string{"0", "-0", "1.50", "123456789012345678", "0.1234567890123456789", "1e5", "-2.5E-3"} {
		number := &Flag[NumberValue]{Name: "n"}
		require.NoError(t, number.Set("n", text), text)
		assert.Equal(t, NumberValue(text), number.Get())

		nullable := &Flag[*NumberValue]{Name: "n"}
		require.NoError(t, nullable.Set("n", text), text)
		assert.Equal(t, Ptr(NumberValue(text)), nullable.Get())

		list := &Flag[[]NumberValue]{Name: "n"}
		require.NoError(t, list.Set("n", text), text)
		assert.Equal(t, []NumberValue{NumberValue(text)}, list.Get())
	}
}

func TestTextThatIsNoJSONNumberIsRefused(t *testing.T) {
	for _, text := range []string{"half", "", " 1", "1 ", "+1", ".5", "5.", "007", "0x10", "1_000", "NaN", "Inf", "1e", "1,5"} {
		assert.ErrorContains(t, (&Flag[NumberValue]{Name: "n"}).Set("n", text), "not a number", text)
		assert.ErrorContains(t, (&Flag[*NumberValue]{Name: "n"}).Set("n", text), "not a number", text)
		assert.ErrorContains(t, (&Flag[float64]{Name: "n"}).Set("n", text), "not a number", text)
	}
}

func TestANumberOfAPathIsRefusedRatherThanRounded(t *testing.T) {
	for text, want := range map[string]float64{"2.50": 2.5, "-1e3": -1000, "0.1": 0.1, "0.0": 0, "100": 100} {
		number := &Flag[float64]{Name: "n"}
		require.NoError(t, number.Set("n", text), text)
		assert.Equal(t, want, number.Get())
	}
	for _, text := range []string{"123456789012345678", "0.1234567890123456789", "1e400", "1e-400"} {
		assert.ErrorContains(t, (&Flag[float64]{Name: "n"}).Set("n", text), "digits", text)
	}
}

func TestNullableValues(t *testing.T) {
	name := &Flag[*string]{Name: "name"}
	require.NoError(t, name.Set("name", "null"))
	assert.Nil(t, name.Get())
	assert.True(t, name.IsSet())

	limit := &Flag[*int64]{Name: "limit"}
	require.NoError(t, limit.Set("limit", "5"))
	assert.Equal(t, int64(5), *limit.Get().(*int64))
	assert.Equal(t, "5", limit.GetValue())

	unset := &Flag[*bool]{Name: "unset"}
	require.NoError(t, unset.PreParse())
	assert.False(t, unset.IsSet())
	assert.Equal(t, "null", unset.GetValue())

	word := &Flag[*string]{Name: "word"}
	require.NoError(t, word.Set("word", "nullable"))
	assert.Equal(t, "nullable", *word.Get().(*string))
}

func TestObjectAndAnyValuesAcceptRelaxedYAMLOrJSON(t *testing.T) {
	object := &Flag[map[string]any]{Name: "object"}
	require.NoError(t, object.Set("object", `{"a": 1, "b": [true]}`))
	assert.Equal(t, map[string]any{"a": uint64(1), "b": []any{true}}, object.Get())

	relaxed := &Flag[map[string]any]{Name: "relaxed"}
	require.NoError(t, relaxed.Set("relaxed", "{name: x, size: 2}"))
	assert.Equal(t, "x", relaxed.Get().(map[string]any)["name"])

	null := &Flag[map[string]any]{Name: "null"}
	require.NoError(t, null.Set("null", "null"))
	assert.Nil(t, null.Get())

	anything := &Flag[any]{Name: "anything"}
	require.NoError(t, anything.Set("anything", "[1, two]"))
	assert.Equal(t, []any{uint64(1), "two"}, anything.Get())
}

func TestPlainWordsAndFileReferencesStayStrings(t *testing.T) {
	for _, raw := range []string{"0b7d-41fe-a9", "c3RhaW4=", "size.large", "@notes.txt", "...draft"} {
		flag := &Flag[any]{Name: "value"}
		require.NoError(t, flag.Set("value", raw), raw)
		assert.Equal(t, raw, flag.Get(), raw)
	}

	broken := &Flag[any]{Name: "broken"}
	err := broken.Set("broken", "{key: [")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "not valid YAML or JSON")
}

func TestNullInUntypedValues(t *testing.T) {
	list := &Flag[[]any]{Name: "list"}
	require.NoError(t, list.Set("list", "null"))
	assert.Equal(t, []any{nil}, list.Get())

	validated := &Flag[any]{Name: "value", BodyPath: "value", Validator: func(any) error { return nil }}
	require.NoError(t, validated.Set("value", "null"))
	assert.Nil(t, validated.Get())
	assert.True(t, validated.IsSet())
}

func TestObjectFlagRejectsAScalar(t *testing.T) {
	assert.Error(t, (&Flag[map[string]any]{Name: "object"}).Set("object", "word"))
}

func TestRepeatedFlagsBuildAList(t *testing.T) {
	tags := &Flag[[]string]{Name: "tag", Default: []string{"default"}}
	ids := &Flag[[]int64]{Name: "id"}
	items := &Flag[[]map[string]any]{Name: "item"}
	values := &Flag[[]any]{Name: "value"}
	runCommand(t, []cli.Flag{tags, ids, items, values},
		"--tag", "a", "--tag", "b", "--id", "1", "--id", "2",
		"--item", "{x: 1}", "--item", `{"y": 2}`, "--value", "1", "--value", "[2, 3]")

	assert.Equal(t, []string{"a", "b"}, tags.Get())
	assert.Equal(t, []int64{1, 2}, ids.Get())
	assert.Equal(t, []map[string]any{{"x": uint64(1)}, {"y": uint64(2)}}, items.Get())
	assert.Equal(t, []any{uint64(1), []any{uint64(2), uint64(3)}}, values.Get())
	assert.Equal(t, 2, tags.Count())
	assert.True(t, tags.IsMultiValueFlag())
}

func TestUnsetListKeepsItsDefault(t *testing.T) {
	tags := &Flag[[]string]{Name: "tag", Default: []string{"default"}}
	runCommand(t, []cli.Flag{tags})
	assert.Equal(t, []string{"default"}, tags.Get())
	assert.False(t, tags.IsSet())
}

func TestDateAndTimeValuesAreNormalised(t *testing.T) {
	date := &Flag[DateValue]{Name: "date"}
	require.NoError(t, date.Set("date", "Jan 2, 2006"))
	assert.Equal(t, DateValue("2006-01-02"), date.Get())

	dateTime := &Flag[DateTimeValue]{Name: "at"}
	require.NoError(t, dateTime.Set("at", "2006-01-02 15:04:05"))
	assert.Equal(t, DateTimeValue("2006-01-02T15:04:05Z"), dateTime.Get())

	clock := &Flag[*TimeValue]{Name: "clock"}
	require.NoError(t, clock.Set("clock", "3:04 PM"))
	assert.Equal(t, TimeValue("15:04:00"), *clock.Get().(*TimeValue))

	dates := &Flag[[]DateValue]{Name: "dates"}
	require.NoError(t, dates.Set("dates", "01/02/2006"))
	assert.Equal(t, []DateValue{"2006-01-02"}, dates.Get())

	assert.Error(t, (&Flag[DateValue]{Name: "bad"}).Set("bad", "yesterday"))
}

func TestTypeNames(t *testing.T) {
	assert.Equal(t, "string", (&Flag[string]{}).TypeName())
	assert.Equal(t, "string", (&Flag[*string]{}).TypeName())
	assert.Equal(t, "int", (&Flag[[]int64]{}).TypeName())
	assert.Equal(t, "float", (&Flag[NumberValue]{}).TypeName())
	assert.Equal(t, "boolean", (&Flag[*bool]{}).TypeName())
	assert.Equal(t, "datetime", (&Flag[DateTimeValue]{}).TypeName())
	assert.Equal(t, "date", (&Flag[[]DateValue]{}).TypeName())
	assert.Equal(t, "time", (&Flag[TimeValue]{}).TypeName())
	assert.Equal(t, "string=any", (&Flag[map[string]any]{}).TypeName())
	assert.Equal(t, "", (&Flag[any]{}).TypeName())
	assert.Equal(t, "string", (&InnerFlag[string]{}).TypeName())
}

func TestBooleanFlagsTakeNoValueButNullableBooleansDo(t *testing.T) {
	assert.True(t, (&Flag[bool]{}).IsBoolFlag())
	assert.False(t, (&Flag[bool]{}).TakesValue())
	assert.False(t, (&Flag[*bool]{}).IsBoolFlag())
	assert.True(t, (&Flag[*bool]{}).TakesValue())
}

func TestRequiredRequestFlagsAreLeftToTheStdinCheck(t *testing.T) {
	assert.False(t, (&Flag[string]{Required: true, PathParam: "id"}).IsRequired())
	assert.True(t, (&Flag[string]{Required: true, PathParam: "id"}).IsRequiredAsFlagOrStdin())
	assert.True(t, (&Flag[string]{Required: true}).IsRequired())
	assert.False(t, (&Flag[string]{Required: true, Const: true}).IsRequiredAsFlagOrStdin())
}

func TestConstFlagIsAlwaysSent(t *testing.T) {
	kind := &Flag[string]{Name: "kind", Default: "fixed", Const: true, BodyPath: "kind"}
	cmd := runCommand(t, []cli.Flag{kind})
	assert.Equal(t, map[string]any{"kind": "fixed"}, ExtractRequestContents(cmd).Body)
}

func TestLocalIsTheFlagsOwnSetting(t *testing.T) {
	assert.False(t, (&Flag[string]{}).IsLocal())
	assert.True(t, (&Flag[string]{Local: true}).IsLocal())
}

func TestEnvironmentSourceFillsAnUnsetFlag(t *testing.T) {
	t.Setenv("REQUESTFLAG_TEST_KEY", "from-env")
	t.Setenv("REQUESTFLAG_TEST_EMPTY", "")
	key := &Flag[string]{Name: "key", Sources: cli.EnvVars("REQUESTFLAG_TEST_KEY"), HeaderPath: "X-Key"}
	empty := &Flag[int64]{Name: "empty", Sources: cli.EnvVars("REQUESTFLAG_TEST_EMPTY"), Default: 3}
	cmd := runCommand(t, []cli.Flag{key, empty})

	assert.Equal(t, "from-env", key.Get())
	assert.Equal(t, int64(3), empty.Get())
	assert.Equal(t, []string{"REQUESTFLAG_TEST_KEY"}, key.GetEnvVars())
	assert.Equal(t, map[string]any{"X-Key": "from-env"}, ExtractRequestContents(cmd).Headers)

	overridden := &Flag[string]{Name: "key", Sources: cli.EnvVars("REQUESTFLAG_TEST_KEY")}
	runCommand(t, []cli.Flag{overridden}, "--key", "from-flag")
	assert.Equal(t, "from-flag", overridden.Get())
}

func TestValidatorRunsOnEachValue(t *testing.T) {
	flag := &Flag[int64]{Name: "n", Validator: func(n int64) error {
		if n < 0 {
			return assert.AnError
		}
		return nil
	}}
	require.NoError(t, flag.Set("n", "1"))
	assert.ErrorIs(t, flag.Set("n", "-1"), assert.AnError)
}

func TestExtractRequestContentsRoutesEachFlag(t *testing.T) {
	flags := []cli.Flag{
		&Flag[string]{Name: "id", PathParam: "id"},
		&Flag[int64]{Name: "limit", QueryPath: "limit"},
		&Flag[string]{Name: "trace", HeaderPath: "X-Trace"},
		&Flag[string]{Name: "name", BodyPath: "name"},
		&Flag[string]{Name: "unset", BodyPath: "unset"},
		&cli.StringFlag{Name: "plain"},
	}
	cmd := runCommand(t, flags, "--id", "a", "--limit", "2", "--trace", "t", "--name", "n", "--plain", "p")
	contents := ExtractRequestContents(cmd)

	assert.Equal(t, map[string]any{"limit": int64(2)}, contents.Queries)
	assert.Equal(t, map[string]any{"X-Trace": "t"}, contents.Headers)
	assert.Equal(t, map[string]any{"name": "n"}, contents.Body)
}

func TestBodyRootReplacesTheBody(t *testing.T) {
	cmd := runCommand(t, []cli.Flag{&Flag[[]string]{Name: "items", BodyRoot: true}}, "--items", "a")
	assert.Equal(t, []string{"a"}, ExtractRequestContents(cmd).Body)
}

func TestApplyStdinDataToFlagsFillsUnsetLocationsByKeyOrAlias(t *testing.T) {
	id := &Flag[string]{Name: "id", PathParam: "item_id", DataAliases: []string{"itemId"}}
	limit := &Flag[int64]{Name: "limit", QueryPath: "limit"}
	trace := &Flag[string]{Name: "trace", HeaderPath: "X-Trace"}
	tags := &Flag[[]string]{Name: "tag", QueryPath: "tags"}
	name := &Flag[string]{Name: "name", BodyPath: "name"}
	cmd := runCommand(t, []cli.Flag{id, limit, trace, tags, name}, "--trace", "from-flag")

	require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{
		"itemId":  "from-alias",
		"limit":   uint64(7),
		"X-Trace": "from-stdin",
		"tags":    "solo",
		"name":    "body-is-merged-by-the-caller",
	}))

	assert.Equal(t, "from-alias", id.Get())
	assert.Equal(t, int64(7), limit.Get())
	assert.Equal(t, "from-flag", trace.Get(), "a flag wins over the same stdin key")
	assert.Equal(t, []string{"solo"}, tags.Get())
	assert.False(t, name.IsSet())
}

func TestApplyStdinDataToFlagsReportsAnUnparsableValue(t *testing.T) {
	limit := &Flag[int64]{Name: "limit", QueryPath: "limit"}
	cmd := runCommand(t, []cli.Flag{limit})
	err := ApplyStdinDataToFlags(cmd, map[string]any{"limit": "many"})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "--limit")
}

func TestApplyStdinDataToFlagsEncodesStructuredValuesAsJSON(t *testing.T) {
	filter := &Flag[map[string]any]{Name: "filter", QueryPath: "filter"}
	cmd := runCommand(t, []cli.Flag{filter})
	require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{"filter": map[string]any{"a": "b"}}))
	assert.Equal(t, map[string]any{"a": "b"}, filter.Get())
}

func TestGetMissingRequiredFlags(t *testing.T) {
	id := &Flag[string]{Name: "id", Required: true, PathParam: "id"}
	name := &Flag[string]{Name: "name", Required: true, BodyPath: "name"}
	size := &Flag[int64]{Name: "size", Required: true, BodyPath: "size"}
	root := &Flag[any]{Name: "root", Required: true, BodyRoot: true}
	cmd := runCommand(t, []cli.Flag{id, name, size, root}, "--size", "1")

	missing := GetMissingRequiredFlags(cmd, map[string]any{"name": "piped"})
	assert.Equal(t, []cli.Flag{id}, missing)

	missing = GetMissingRequiredFlags(cmd, nil)
	assert.Equal(t, []cli.Flag{id, name, root}, missing)
}

func TestGetMissingRequiredFlagsSkipsConstFlags(t *testing.T) {
	kind := &Flag[string]{Name: "kind", Required: true, Const: true, BodyPath: "kind"}
	cmd := runCommand(t, []cli.Flag{kind})
	assert.Empty(t, GetMissingRequiredFlags(cmd, nil))
}

func TestPtr(t *testing.T) {
	assert.Equal(t, "x", *Ptr("x"))
}

func TestPipedDataFillsAnUnsetHeaderFlag(t *testing.T) {
	trace := &Flag[string]{Name: "trace", HeaderPath: "X-Trace", DataAliases: []string{"trace_id"}}
	cmd := runCommand(t, []cli.Flag{trace})
	require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{"X-Trace": "piped", "trace_id": "alias"}))
	assert.Equal(t, "piped", trace.Get())
}

func TestTheDefaultIsValidated(t *testing.T) {
	flag := &Flag[int64]{Name: "n", Default: -1, Validator: func(n int64) error {
		if n < 0 {
			return assert.AnError
		}
		return nil
	}}
	assert.ErrorIs(t, flag.PreParse(), assert.AnError)
}

func TestAPipedNullSuppliesOnlyANullableFlag(t *testing.T) {
	id := &Flag[string]{Name: "id", Required: true, PathParam: "id"}
	limit := &Flag[int64]{Name: "limit", QueryPath: "limit"}
	cursor := &Flag[*string]{Name: "cursor", QueryPath: "cursor"}
	cmd := runCommand(t, []cli.Flag{id, limit, cursor})
	require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{"id": nil, "limit": nil, "cursor": nil}))

	assert.False(t, id.IsSet())
	assert.False(t, limit.IsSet())
	assert.Equal(t, []cli.Flag{id}, GetMissingRequiredFlags(cmd, nil))
	assert.True(t, cursor.IsSet())
	assert.Nil(t, cursor.Get())
}

func TestHelpRendersStructuredValuesAsOneLineOfYAML(t *testing.T) {
	render := func(flag *Flag[any]) string {
		require.NoError(t, flag.PreParse())
		return flag.GetValue()
	}
	assert.Equal(t, "{a: {b: true}, c: [1, x]}",
		render(&Flag[any]{Default: map[string]any{"c": []any{1, "x"}, "a": map[string]any{"b": true}}}))
	assert.Equal(t, `{"text": "one\ntwo"}`, render(&Flag[any]{Default: map[string]any{"text": "one\ntwo"}}))
	assert.Contains(t, render(&Flag[any]{Default: func() {}}), "0x", "a value with no YAML form uses Go's")

	rows := &Flag[[]map[string]any]{Default: []map[string]any{{"a": 1}, {"b": nil}}}
	require.NoError(t, rows.PreParse())
	assert.Equal(t, "[{a: 1}, {b: null}]", rows.GetValue())

	tags := &Flag[[]string]{Default: []string{"a", "b"}}
	require.NoError(t, tags.PreParse())
	assert.Equal(t, "[a b]", tags.GetValue())
}

func TestARefusedValueLeavesTheFlagAsItWas(t *testing.T) {
	ids := &Flag[[]int64]{Name: "id", Default: []int64{7}, Validator: func(ids []int64) error {
		if len(ids) > 1 {
			return assert.AnError
		}
		return nil
	}}
	require.Error(t, ids.Set("id", "ten"))
	assert.False(t, ids.IsSet())
	assert.Equal(t, []int64{7}, ids.Get())

	require.NoError(t, ids.Set("id", "1"))
	assert.ErrorIs(t, ids.Set("id", "2"), assert.AnError, "the validator sees the whole list")
	assert.Equal(t, []int64{1}, ids.Get())
}

func TestSetValidatesTheDefaultOfAFlagNobodyPrepared(t *testing.T) {
	flag := &Flag[int64]{Name: "n", Default: -1, Validator: func(n int64) error {
		if n < 0 {
			return assert.AnError
		}
		return nil
	}}
	assert.ErrorIs(t, flag.Set("n", "1"), assert.AnError)
	assert.False(t, flag.IsSet())
}

func TestExtractRequestContentsWithNothingSet(t *testing.T) {
	cmd := runCommand(t, []cli.Flag{&Flag[string]{Name: "name", BodyPath: "name"}})
	assert.Equal(t, RequestContents{
		Queries: map[string]any{}, Headers: map[string]any{}, Body: map[string]any{},
	}, ExtractRequestContents(cmd))
}

func TestBodyRootWinsWhateverTheFlagOrder(t *testing.T) {
	cmd := runCommand(t, []cli.Flag{
		&Flag[string]{Name: "root", BodyRoot: true},
		&Flag[string]{Name: "name", BodyPath: "name"},
	}, "--root", "whole", "--name", "n")
	assert.Equal(t, "whole", ExtractRequestContents(cmd).Body)
}

func TestAPipedNullGivesWayToAnAlias(t *testing.T) {
	limit := &Flag[int64]{Name: "limit", QueryPath: "limit", DataAliases: []string{"max"}}
	cmd := runCommand(t, []cli.Flag{limit})
	require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{"limit": nil, "max": uint64(4)}))
	assert.Equal(t, int64(4), limit.Get())
}

func TestAPipedNullSetsObjectAndUntypedFlagsButNoList(t *testing.T) {
	object := &Flag[map[string]any]{Name: "object", QueryPath: "object"}
	untyped := &Flag[any]{Name: "untyped", QueryPath: "untyped"}
	list := &Flag[[]any]{Name: "list", QueryPath: "list"}
	cmd := runCommand(t, []cli.Flag{object, untyped, list})
	require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{"object": nil, "untyped": nil, "list": nil}))

	assert.True(t, object.IsSet())
	assert.Nil(t, object.Get())
	assert.True(t, untyped.IsSet())
	assert.Nil(t, untyped.Get())
	assert.False(t, list.IsSet())
}

func TestADateErrorShowsTheAcceptedLayouts(t *testing.T) {
	err := (&Flag[DateValue]{Name: "day"}).Set("day", "yesterday")
	require.Error(t, err)
	assert.Contains(t, err.Error(), `"yesterday"`)
	assert.Contains(t, err.Error(), "2006-01-02")
}

func TestAPipedListSetsEachElementInOrder(t *testing.T) {
	tags := &Flag[[]string]{Name: "tag", QueryPath: "tags", Default: []string{"default"}}
	ids := &Flag[[]int64]{Name: "id", QueryPath: "ids"}
	days := &Flag[[]DateValue]{Name: "day", HeaderPath: "X-Days"}
	values := &Flag[[]any]{Name: "value", QueryPath: "values"}
	cmd := runCommand(t, []cli.Flag{tags, ids, days, values})
	require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{
		"tags":   []any{"a", "b", uint64(3)},
		"ids":    []any{uint64(1), uint64(2)},
		"X-Days": []any{"01/02/2006"},
		"values": []any{uint64(1), nil, []any{"x"}, map[string]any{"k": "v"}},
	}))

	assert.Equal(t, []string{"a", "b", "3"}, tags.Get())
	assert.Equal(t, []int64{1, 2}, ids.Get())
	assert.Equal(t, []DateValue{"2006-01-02"}, days.Get())
	assert.Equal(t, []any{uint64(1), nil, []any{"x"}, map[string]any{"k": "v"}}, values.Get())
	assert.Equal(t, 3, tags.Count())
}

func TestAnEmptyPipedListSendsAnEmptyList(t *testing.T) {
	tags := &Flag[[]string]{Name: "tag", QueryPath: "tags", Default: []string{"default"}}
	cmd := runCommand(t, []cli.Flag{tags})
	require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{"tags": []any{}}))
	assert.True(t, tags.IsSet())
	assert.Equal(t, map[string]any{"tags": []string{}}, ExtractRequestContents(cmd).Queries)

	checked := &Flag[[]string]{Name: "tag", QueryPath: "tags", Validator: func(tags []string) error {
		if tags != nil && len(tags) == 0 {
			return assert.AnError
		}
		return nil
	}}
	cmd = runCommand(t, []cli.Flag{checked})
	assert.ErrorIs(t, ApplyStdinDataToFlags(cmd, map[string]any{"tags": []any{}}), assert.AnError)
	assert.False(t, checked.IsSet())
}

func TestAPipedListErrorNamesTheFlagAndThePosition(t *testing.T) {
	for _, tc := range []struct {
		flag  cli.Flag
		piped []any
	}{
		{&Flag[[]int64]{Name: "list", QueryPath: "list"}, []any{uint64(1), "two"}},
		{&Flag[[]string]{Name: "list", QueryPath: "list"}, []any{"a", nil}},
		{&Flag[[]string]{Name: "list", QueryPath: "list"}, []any{"a", []any{"b"}}},
		{&Flag[[]string]{Name: "list", QueryPath: "list"}, []any{"a", map[string]any{"b": "c"}}},
		{&Flag[[]map[string]any]{Name: "list", QueryPath: "list"}, []any{map[string]any{}, "word"}},
	} {
		cmd := runCommand(t, []cli.Flag{tc.flag})
		err := ApplyStdinDataToFlags(cmd, map[string]any{"list": tc.piped})
		if assert.Error(t, err, "%v", tc.piped) {
			assert.Contains(t, err.Error(), "--list")
			assert.Contains(t, err.Error(), "element 2")
		}
	}
}

func TestAPipedListOrObjectNeedsAFlagThatHoldsOne(t *testing.T) {
	list, object := []any{"a", "b"}, map[string]any{"a": "b"}
	for _, tc := range []struct {
		flag  cli.Flag
		piped any
	}{
		{&Flag[string]{Name: "one", QueryPath: "one"}, list},
		{&Flag[*string]{Name: "one", QueryPath: "one"}, list},
		{&Flag[int64]{Name: "one", QueryPath: "one"}, list},
		{&Flag[map[string]any]{Name: "one", QueryPath: "one"}, list},
		{&Flag[string]{Name: "one", PathParam: "one"}, []any{}},
		{&Flag[string]{Name: "one", QueryPath: "one"}, object},
		{&Flag[*string]{Name: "one", QueryPath: "one"}, object},
		{&Flag[[]string]{Name: "one", QueryPath: "one"}, object},
	} {
		cmd := runCommand(t, []cli.Flag{tc.flag})
		err := ApplyStdinDataToFlags(cmd, map[string]any{"one": tc.piped})
		assert.ErrorContains(t, err, "--one", "%T %v", tc.flag, tc.piped)
		assert.False(t, tc.flag.IsSet(), "%T %v", tc.flag, tc.piped)
	}
}

func TestAPipedListOrObjectFillsAnUntypedFlag(t *testing.T) {
	for _, piped := range []any{[]any{"a", uint64(1)}, []any{}, map[string]any{"a": "b"}} {
		untyped := &Flag[any]{Name: "value", QueryPath: "value"}
		cmd := runCommand(t, []cli.Flag{untyped})
		require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{"value": piped}))
		assert.Equal(t, piped, untyped.Get())
	}
}

func TestAPipedObjectIsOneElementOfAListOfObjects(t *testing.T) {
	items := &Flag[[]map[string]any]{Name: "item", QueryPath: "items"}
	cmd := runCommand(t, []cli.Flag{items})
	require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{"items": map[string]any{"a": "b"}}))
	assert.Equal(t, []map[string]any{{"a": "b"}}, items.Get())
}

func TestAListOnTheCommandLineWinsOverTheWholePipedList(t *testing.T) {
	tags := &Flag[[]string]{Name: "tag", QueryPath: "tags"}
	cmd := runCommand(t, []cli.Flag{tags}, "--tag", "flag")
	require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{"tags": []any{"a", "b"}}))
	assert.Equal(t, []string{"flag"}, tags.Get())
}

// pipe decodes YAML the way piped data is read, and applies it to unset flags.
func pipe(t *testing.T, piped string, flags ...cli.Flag) error {
	t.Helper()
	var data map[string]any
	require.NoError(t, DecodeYAML([]byte(piped), &data))
	return ApplyStdinDataToFlags(runCommand(t, flags), data)
}

func TestAPipedStringIsNeverParsedAgain(t *testing.T) {
	for _, text := range []string{"1.0", "0x10", "true", "null", "a: b", "{key: [", "[1]", "2026-01-02", ""} {
		untyped := &Flag[any]{Name: "untyped", QueryPath: "v"}
		nullable := &Flag[*string]{Name: "nullable", QueryPath: "v"}
		plain := &Flag[string]{Name: "plain", QueryPath: "v"}
		list := &Flag[[]any]{Name: "list", QueryPath: "list"}
		cmd := runCommand(t, []cli.Flag{untyped, nullable, plain, list})
		require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{"v": text, "list": []any{text}}), text)

		assert.Equal(t, text, untyped.Get())
		assert.Equal(t, &text, nullable.Get())
		assert.Equal(t, text, plain.Get())
		assert.Equal(t, []any{text}, list.Get())
	}
}

func TestQuotesInPipedYAMLDecideTheType(t *testing.T) {
	quoted, bare := &Flag[any]{Name: "quoted", QueryPath: "quoted"}, &Flag[any]{Name: "bare", QueryPath: "bare"}
	word, null := &Flag[*string]{Name: "word", QueryPath: "word"}, &Flag[*string]{Name: "null", QueryPath: "none"}
	require.NoError(t, pipe(t, `{quoted: "1.5", bare: 1.5, word: "null", none: null}`, quoted, bare, word, null))
	assert.Equal(t, "1.5", quoted.Get())
	assert.Equal(t, NumberValue("1.5"), bare.Get())
	assert.Equal(t, Ptr("null"), word.Get())
	assert.True(t, null.IsSet())
	assert.Nil(t, null.Get())
}

func TestAValueOnTheCommandLineIsStillParsed(t *testing.T) {
	untyped := &Flag[any]{Name: "untyped", QueryPath: "v"}
	nullable := &Flag[*string]{Name: "nullable", QueryPath: "w"}
	runCommand(t, []cli.Flag{untyped, nullable}, "--untyped", "a: b", "--nullable", "null")
	assert.Equal(t, map[string]any{"a": "b"}, untyped.Get())
	assert.Nil(t, nullable.Get())
}

func TestPipedConversionsThatLoseNothing(t *testing.T) {
	for _, tc := range []struct {
		flag  cli.Flag
		piped any
		want  any
	}{
		{&Flag[float64]{Name: "v", QueryPath: "v"}, uint64(3), 3.0},
		{&Flag[float64]{Name: "v", QueryPath: "v"}, int64(-3), -3.0},
		{&Flag[NumberValue]{Name: "v", QueryPath: "v"}, uint64(18446744073709551615), NumberValue("18446744073709551615")},
		{&Flag[NumberValue]{Name: "v", QueryPath: "v"}, -1.5, NumberValue("-1.5")},
		{&Flag[*NumberValue]{Name: "v", QueryPath: "v"}, uint64(3), Ptr(NumberValue("3"))},
		{&Flag[int64]{Name: "v", QueryPath: "v"}, 1000.0, int64(1000)},
		{&Flag[int64]{Name: "v", QueryPath: "v"}, NumberValue("1.0e18"), int64(1e18)},
		{&Flag[int64]{Name: "v", QueryPath: "v"}, NumberValue("9223372036854775807"), int64(math.MaxInt64)},
		{&Flag[float64]{Name: "v", QueryPath: "v"}, NumberValue("0.10"), 0.1},
		{&Flag[*NumberValue]{Name: "v", QueryPath: "v"}, NumberValue("1.10"), Ptr(NumberValue("1.10"))},
		{&Flag[[]NumberValue]{Name: "v", QueryPath: "v"}, []any{NumberValue("1.10"), uint64(2)}, []NumberValue{"1.10", "2"}},
		{&Flag[int64]{Name: "v", QueryPath: "v"}, uint64(math.MaxInt64), int64(math.MaxInt64)},
		{&Flag[string]{Name: "v", QueryPath: "v"}, uint64(18446744073709551615), "18446744073709551615"},
		{&Flag[*string]{Name: "v", QueryPath: "v"}, int64(-7), Ptr("-7")},
		{&Flag[*bool]{Name: "v", QueryPath: "v"}, false, Ptr(false)},
		{&Flag[DateValue]{Name: "v", QueryPath: "v"}, "Jan 2, 2006", DateValue("2006-01-02")},
		{&Flag[DateTimeValue]{Name: "v", QueryPath: "v"}, "2006-01-02T15:04:05.123+05:30",
			DateTimeValue("2006-01-02T15:04:05.123+05:30")},
		{&Flag[DateTimeValue]{Name: "v", QueryPath: "v"}, "2006-01-02 15:04:05.5", DateTimeValue("2006-01-02T15:04:05.5Z")},
		{&Flag[*TimeValue]{Name: "v", QueryPath: "v"}, "15:04:05.5+02:00", Ptr(TimeValue("15:04:05.5+02:00"))},
		{&Flag[TimeValue]{Name: "v", QueryPath: "v"}, "3:04 PM", TimeValue("15:04:00")},
	} {
		cmd := runCommand(t, []cli.Flag{tc.flag})
		require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{"v": tc.piped}), "%T %v", tc.flag, tc.piped)
		assert.Equal(t, tc.want, tc.flag.Get(), "%T %v", tc.flag, tc.piped)
	}
}

func TestAPipedValueOfTheWrongTypeIsAnError(t *testing.T) {
	for _, tc := range []struct {
		flag  cli.Flag
		piped any
	}{
		{&Flag[int64]{Name: "one", QueryPath: "one"}, "7"},
		{&Flag[int64]{Name: "one", QueryPath: "one"}, 1.5},
		{&Flag[int64]{Name: "one", QueryPath: "one"}, uint64(math.MaxInt64) + 1},
		{&Flag[int64]{Name: "one", QueryPath: "one"}, math.NaN()},
		{&Flag[int64]{Name: "one", QueryPath: "one"}, true},
		{&Flag[float64]{Name: "one", QueryPath: "one"}, "1.5"},
		{&Flag[float64]{Name: "one", QueryPath: "one"}, NumberValue("0.12345678901234567890")},
		{&Flag[int64]{Name: "one", QueryPath: "one"}, NumberValue("9007199254740993.5")},
		{&Flag[int64]{Name: "one", QueryPath: "one"}, NumberValue("1e400")},
		{&Flag[string]{Name: "one", QueryPath: "one"}, NumberValue("1.10")},
		{&Flag[NumberValue]{Name: "one", QueryPath: "one"}, "1.5"},
		{&Flag[NumberValue]{Name: "one", QueryPath: "one"}, true},
		{&Flag[NumberValue]{Name: "one", QueryPath: "one"}, math.Inf(1)},
		{&Flag[NumberValue]{Name: "one", QueryPath: "one"}, math.NaN()},
		{&Flag[float64]{Name: "one", QueryPath: "one"}, uint64(1<<53 + 1)},
		{&Flag[bool]{Name: "one", QueryPath: "one"}, "true"},
		{&Flag[bool]{Name: "one", QueryPath: "one"}, uint64(1)},
		{&Flag[string]{Name: "one", QueryPath: "one"}, 1.5},
		{&Flag[string]{Name: "one", QueryPath: "one"}, true},
		{&Flag[DateValue]{Name: "one", QueryPath: "one"}, uint64(20060102)},
		{&Flag[DateValue]{Name: "one", QueryPath: "one"}, "yesterday"},
		{&Flag[map[string]any]{Name: "one", QueryPath: "one"}, "{a: 1}"},
	} {
		cmd := runCommand(t, []cli.Flag{tc.flag})
		err := ApplyStdinDataToFlags(cmd, map[string]any{"one": tc.piped})
		assert.ErrorContains(t, err, "--one", "%T %v", tc.flag, tc.piped)
		assert.False(t, tc.flag.IsSet(), "%T %v", tc.flag, tc.piped)
	}
}

func TestAPipedDateTimeWithAnUnknownZoneIsAnError(t *testing.T) {
	at := &Flag[DateTimeValue]{Name: "at", QueryPath: "at"}
	assert.ErrorContains(t, pipe(t, `at: "Mon, 02 Jan 2006 15:04:05 QQT"`, at), "QQT")
	require.NoError(t, pipe(t, `at: "Mon, 02 Jan 2006 15:04:05 GMT"`, at))
	assert.Equal(t, DateTimeValue("2006-01-02T15:04:05Z"), at.Get())
}

func TestAPipedValueIsValidated(t *testing.T) {
	flag := &Flag[int64]{Name: "n", QueryPath: "n", Validator: func(n int64) error {
		if n > 5 {
			return assert.AnError
		}
		return nil
	}}
	assert.ErrorIs(t, pipe(t, "n: 6", flag), assert.AnError)
	assert.False(t, flag.IsSet())
}

func TestDateTimesFollowTheSameRulesTypedAndPiped(t *testing.T) {
	for text, want := range map[string]DateTimeValue{
		"2006-01-02T15:04:05.123Z":      "2006-01-02T15:04:05.123Z",
		"2006-01-02T15:04:05.5-05:00":   "2006-01-02T15:04:05.5-05:00",
		"2006-01-02 15:04:05.25":        "2006-01-02T15:04:05.25Z",
		"Mon, 02 Jan 2006 15:04:05 GMT": "2006-01-02T15:04:05Z",
	} {
		typed := &Flag[DateTimeValue]{Name: "at", QueryPath: "at"}
		runCommand(t, []cli.Flag{typed}, "--at", text)
		assert.Equal(t, want, typed.Get(), text)

		piped := &Flag[DateTimeValue]{Name: "at", QueryPath: "at"}
		cmd := runCommand(t, []cli.Flag{piped})
		require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{"at": text}))
		assert.Equal(t, want, piped.Get(), text)
	}
}

func TestATypedTimeKeepsItsFractionAndZone(t *testing.T) {
	at := &Flag[TimeValue]{Name: "at"}
	runCommand(t, []cli.Flag{at}, "--at", "15:04:05.5+02:00")
	assert.Equal(t, TimeValue("15:04:05.5+02:00"), at.Get())
}

// useLocalZone makes one zone the machine's own for a test.
func useLocalZone(t *testing.T, name string, offset int) {
	t.Helper()
	previous := time.Local
	time.Local = time.FixedZone(name, offset)
	t.Cleanup(func() { time.Local = previous })
}

func TestAZoneNameThatIsNotUTCIsAnErrorOnAnyMachine(t *testing.T) {
	for _, zone := range []string{"PST", "EST"} {
		useLocalZone(t, zone, -5*60*60)
		text := "Mon, 02 Jan 2006 15:04:05 EST"

		typed := &Flag[DateTimeValue]{Name: "at", QueryPath: "at"}
		cmd := &cli.Command{Name: "test", Flags: []cli.Flag{typed}, Writer: io.Discard, ErrWriter: io.Discard}
		typedErr := cmd.Run(context.Background(), []string{"test", "--at", text})

		piped := &Flag[DateTimeValue]{Name: "at", QueryPath: "at"}
		pipedErr := ApplyStdinDataToFlags(runCommand(t, []cli.Flag{piped}), map[string]any{"at": text})

		for _, err := range []error{typedErr, pipedErr} {
			for _, want := range []string{"-at", "EST", "-05:00"} {
				assert.ErrorContains(t, err, want, "on a machine in %s", zone)
			}
		}
	}
}

func TestAnOffsetIsReadOnAMachineInThatZone(t *testing.T) {
	useLocalZone(t, "WET", 0)
	at := &Flag[DateTimeValue]{Name: "at", QueryPath: "at"}
	require.NoError(t, pipe(t, `at: "2006-01-02T15:04:05+00:00"`, at))
	assert.Equal(t, DateTimeValue("2006-01-02T15:04:05Z"), at.Get())
}

func TestOriginSaysWhereAValueCameFrom(t *testing.T) {
	t.Setenv("REQUESTFLAG_TEST_ORIGIN", "@env.txt")
	unset := &Flag[string]{Name: "unset", Default: "@default.txt", Const: true, QueryPath: "unset"}
	env := &Flag[string]{Name: "env", QueryPath: "env", Sources: cli.EnvVars("REQUESTFLAG_TEST_ORIGIN")}
	typed := &Flag[string]{Name: "typed", QueryPath: "typed", Sources: cli.EnvVars("REQUESTFLAG_TEST_ORIGIN")}
	piped := &Flag[string]{Name: "piped", QueryPath: "piped"}
	cmd := runCommand(t, []cli.Flag{unset, env, typed, piped}, "--typed", "@typed.txt")
	require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{"typed": "@piped.txt", "piped": "@piped.txt"}))

	assert.Equal(t, OriginDefault, unset.OriginOf())
	assert.Equal(t, OriginEnvironment, env.OriginOf())
	assert.Equal(t, OriginCommandLine, typed.OriginOf())
	assert.Equal(t, "@typed.txt", typed.Get())
	assert.Equal(t, OriginPiped, piped.OriginOf())
	assert.Equal(t, "@piped.txt", piped.Get(), "a piped @ value is sent as that text")
}

func TestAPipedFileReferenceIsMarkedAsPipedAtEveryDepth(t *testing.T) {
	untyped := &Flag[any]{Name: "untyped", QueryPath: "untyped"}
	object := &Flag[map[string]any]{Name: "object", QueryPath: "object"}
	list := &Flag[[]string]{Name: "list", QueryPath: "list"}
	rows := &Flag[[]map[string]any]{Name: "rows", QueryPath: "rows"}
	require.NoError(t, pipe(t, `
untyped: {a: ["@x", {b: "@x"}]}
object: {a: {b: ["@x"]}}
list: ["x", "@x"]
rows: [{a: "@x"}]
`, untyped, object, list, rows))

	assert.Equal(t, "@x", list.Get().([]string)[1])
	for _, tc := range []struct {
		flag HasOrigin
		path []string
	}{
		{untyped, nil}, {untyped, []string{"a"}}, {untyped, []string{"a", "0"}}, {untyped, []string{"a", "1", "b"}},
		{object, nil}, {object, []string{"a", "b", "0"}},
		{list, nil}, {list, []string{"1"}},
		{rows, nil}, {rows, []string{"0", "a"}},
	} {
		assert.Equal(t, OriginPiped, tc.flag.OriginOf(tc.path...), "%T %v", tc.flag, tc.path)
	}
}

func TestATypedListOrObjectIsTypedAtEveryDepth(t *testing.T) {
	list := &Flag[[]string]{Name: "list"}
	untyped := &Flag[any]{Name: "untyped"}
	runCommand(t, []cli.Flag{list, untyped}, "--list", "a", "--list", "@b", "--untyped", `{a: ["@x"]}`)
	assert.Equal(t, OriginCommandLine, list.OriginOf("1"))
	assert.Equal(t, OriginCommandLine, untyped.OriginOf("a", "0"))
}

func TestAnUnknownOriginIsNotTyped(t *testing.T) {
	never := &Flag[string]{Name: "never", Default: "@default"}
	assert.Equal(t, OriginUnknown, never.OriginOf())

	object := &Flag[map[string]any]{Name: "object"}
	require.NoError(t, object.Set("object", `{a: {b: ["@typed"]}, none: null}`))
	assert.Equal(t, OriginCommandLine, object.OriginOf("a", "b", "0"))
	for _, path := range [][]string{
		{"missing"}, {"a", "missing"}, {"a", "b", "1"}, {"a", "b", "00"}, {"a", "b", "-1"}, {"a", "b", "0", "c"}, {"none", "x"},
	} {
		assert.Equal(t, OriginUnknown, object.OriginOf(path...), "%v is not part of the value", path)
	}
}

func TestSetMarksOnlyTheNewElementsOfAPipedList(t *testing.T) {
	tags := &Flag[[]string]{Name: "tag"}
	require.NoError(t, tags.setPiped([]any{"@piped", "@piped"}))
	require.NoError(t, tags.Set("tag", "@typed"))

	assert.Equal(t, []string{"@piped", "@piped", "@typed"}, tags.Get())
	assert.Equal(t, OriginPiped, tags.OriginOf("0"))
	assert.Equal(t, OriginPiped, tags.OriginOf("1"))
	assert.Equal(t, OriginCommandLine, tags.OriginOf("2"))
	assert.Equal(t, OriginPiped, tags.OriginOf())
}

func TestAListFromTheEnvironmentIsNotTyped(t *testing.T) {
	t.Setenv("REQUESTFLAG_TEST_ORIGIN", "@env")
	tags := &Flag[[]string]{Name: "tag", Sources: cli.EnvVars("REQUESTFLAG_TEST_ORIGIN")}
	runCommand(t, []cli.Flag{tags})
	assert.Equal(t, OriginEnvironment, tags.OriginOf("0"))
}

func TestIsPlainWord(t *testing.T) {
	for _, word := range []string{"...draft", "a-b_c.d=", "\u00e9t\u00e9", "\u0663"} {
		assert.True(t, isPlainWord(word), word)
	}
	for _, text := range []string{"{key: [", "two words", "a:b", "line\n", "50%"} {
		assert.False(t, isPlainWord(text), text)
	}
}

func TestAPipedValueReplacesAConstantNobodyGave(t *testing.T) {
	unset := &Flag[string]{Name: "version", QueryPath: "version", Default: "1", Const: true}
	require.NoError(t, pipe(t, `version: "2"`, unset))
	assert.Equal(t, "2", unset.Get())

	typed := &Flag[string]{Name: "version", QueryPath: "version", Default: "1", Const: true}
	cmd := runCommand(t, []cli.Flag{typed}, "--version", "3")
	require.NoError(t, ApplyStdinDataToFlags(cmd, map[string]any{"version": "2"}))
	assert.Equal(t, "3", typed.Get())
}

func TestIsGivenIsFalseForADefault(t *testing.T) {
	constant := &Flag[string]{Name: "kind", Default: "fixed", Const: true}
	runCommand(t, []cli.Flag{constant})
	assert.True(t, constant.IsSet())
	assert.False(t, IsGiven(constant))
	require.NoError(t, constant.Set("kind", "x"))
	assert.True(t, IsGiven(constant))
	assert.False(t, IsGiven(&cli.StringFlag{Name: "plain"}))
}
