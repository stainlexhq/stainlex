package requestflag

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/urfave/cli/v3"
)

// filterCommand is an update command whose `--filter` object has two inner flags, as a generated
// command declares them.
func filterCommand() (cli.Command, *Flag[map[string]any]) {
	filter := &Flag[map[string]any]{Name: "filter", BodyPath: "filter"}
	cmd := WithInnerFlags(cli.Command{
		Name:  "update",
		Flags: []cli.Flag{&Flag[string]{Name: "id", PathParam: "id"}, filter},
	}, map[string][]HasOuterFlag{
		"filter": {
			&InnerFlag[string]{Name: "filter.path", InnerField: "path", DataAliases: []string{"attributePath"}},
			&InnerFlag[int64]{Name: "filter.limit", InnerField: "limit"},
		},
	})
	return cmd, filter
}

func TestWithInnerFlagsPlacesInnerFlagsAfterTheirOuterFlag(t *testing.T) {
	cmd, filter := filterCommand()

	var names []string
	for _, flag := range cmd.Flags {
		names = append(names, flag.Names()[0])
	}
	assert.Equal(t, []string{"id", "filter", "filter.path", "filter.limit"}, names)
	assert.Same(t, filter, cmd.Flags[2].(HasOuterFlag).GetOuterFlag())
	assert.NoError(t, CheckInnerFlags(cmd))
}

func TestWithInnerFlagsMatchesAnOuterAlias(t *testing.T) {
	outer := &Flag[map[string]any]{Name: "filter", Aliases: []string{"f"}}
	cmd := WithInnerFlags(cli.Command{Flags: []cli.Flag{outer}}, map[string][]HasOuterFlag{
		"f": {&InnerFlag[string]{Name: "f.path", InnerField: "path"}},
	})
	assert.Len(t, cmd.Flags, 2)
	assert.NoError(t, CheckInnerFlags(cmd))
}

func TestWithInnerFlagsWithNoneLeavesTheCommand(t *testing.T) {
	cmd := cli.Command{Name: "plain", Flags: []cli.Flag{&Flag[string]{Name: "id"}}}
	assert.Equal(t, cmd.Flags, WithInnerFlags(cmd, nil).Flags)
}

func TestWithInnerFlagsPanicsOnAnUnknownOuterFlag(t *testing.T) {
	assert.PanicsWithValue(t, "inner flags name no outer flag: [a b]", func() {
		WithInnerFlags(cli.Command{Flags: []cli.Flag{&Flag[string]{Name: "id"}}}, map[string][]HasOuterFlag{
			"b": {&InnerFlag[string]{Name: "b.x"}},
			"a": {&InnerFlag[string]{Name: "a.x"}},
		})
	})
}

func TestCheckInnerFlagsReportsAMissingOuterFlagAndABadPrefix(t *testing.T) {
	outer := &Flag[map[string]any]{Name: "filter"}
	cmd := cli.Command{Flags: []cli.Flag{
		outer,
		&InnerFlag[string]{Name: "orphan.x"},
		&InnerFlag[string]{Name: "other.x", OuterFlag: outer},
	}}
	err := CheckInnerFlags(cmd)
	require.Error(t, err)
	assert.Equal(t,
		"inner flag orphan.x has no outer flag; inner flag other.x is not named after its outer flag",
		err.Error())
}

func TestInnerFlagsSetFieldsOnTheOuterObject(t *testing.T) {
	cmd, filter := filterCommand()
	parsed := runCommand(t, cmd.Flags, "--filter.path", "a.b", "--filter.limit", "3")

	assert.True(t, filter.IsSet())
	assert.Equal(t, map[string]any{"path": "a.b", "limit": int64(3)}, filter.Get())
	assert.Equal(t, map[string]any{"filter": map[string]any{"path": "a.b", "limit": int64(3)}},
		ExtractRequestContents(parsed).Body)
}

func TestInnerFlagsMergeIntoAnOuterValue(t *testing.T) {
	cmd, filter := filterCommand()
	runCommand(t, cmd.Flags, "--filter", "{path: old, mode: any}", "--filter.path", "new")
	assert.Equal(t, map[string]any{"path": "new", "mode": "any"}, filter.Get())
}

func TestInnerFlagsOnAListStartANewObjectWhenAFieldRepeats(t *testing.T) {
	items := &Flag[[]map[string]any]{Name: "item", BodyPath: "items"}
	cmd := WithInnerFlags(cli.Command{Flags: []cli.Flag{items}}, map[string][]HasOuterFlag{
		"item": {
			&InnerFlag[string]{Name: "item.name", InnerField: "name"},
			&InnerFlag[int64]{Name: "item.qty", InnerField: "qty"},
		},
	})
	runCommand(t, cmd.Flags, "--item.name", "a", "--item.qty", "1", "--item.name", "b")
	assert.Equal(t, []map[string]any{{"name": "a", "qty": int64(1)}, {"name": "b"}}, items.Get())
}

func TestInnerFlagsSeedAnUntypedOuterFlag(t *testing.T) {
	object := &Flag[any]{Name: "meta", BodyPath: "meta"}
	list := &Flag[any]{Name: "rows", BodyPath: "rows"}
	cmd := WithInnerFlags(cli.Command{Flags: []cli.Flag{object, list}}, map[string][]HasOuterFlag{
		"meta": {&InnerFlag[string]{Name: "meta.key", InnerField: "key"}},
		"rows": {&InnerFlag[bool]{Name: "rows.on", InnerField: "on", OuterIsArrayOfObjects: true}},
	})
	runCommand(t, cmd.Flags, "--meta.key", "k", "--rows.on", "--rows.on")

	assert.Equal(t, map[string]any{"key": "k"}, object.Get())
	assert.Equal(t, []map[string]any{{"on": true}, {"on": true}}, list.Get())
}

func TestInnerFlagRejectsABadValueAndAnOuterFlagWithoutFields(t *testing.T) {
	cmd, _ := filterCommand()
	limit := cmd.Flags[3]
	assert.Error(t, limit.Set("filter.limit", "lots"))

	orphan := &InnerFlag[string]{Name: "x.y", InnerField: "y", OuterFlag: &cli.StringFlag{Name: "x"}}
	assert.Error(t, orphan.Set("x.y", "v"))
}

func TestInnerFlagIsNeverItselfSet(t *testing.T) {
	inner := &InnerFlag[string]{Name: "filter.path", Usage: "the path", DefaultText: "none"}
	assert.False(t, inner.IsSet())
	assert.Equal(t, "", inner.Get())
	assert.Equal(t, "the path", inner.GetUsage())
	assert.Equal(t, "none", inner.GetDefaultText())
	assert.Equal(t, "", inner.GetValue())
	assert.Nil(t, inner.GetEnvVars())
	assert.False(t, inner.IsMultiValueFlag())
	assert.True(t, inner.TakesValue())
	assert.False(t, (&InnerFlag[bool]{}).TakesValue())
}

func TestApplyStdinDataToFlagsSetsAnInnerFlagFromTheNestedObject(t *testing.T) {
	cmd, filter := filterCommand()
	parsed := runCommand(t, cmd.Flags)

	require.NoError(t, ApplyStdinDataToFlags(parsed, map[string]any{
		"filter": map[string]any{"attributePath": "by-alias", "limit": uint64(9)},
	}))
	assert.Equal(t, map[string]any{"path": "by-alias", "limit": int64(9)}, filter.Get())
}

func TestAFieldSetOnTheCommandLineWinsOverPipedData(t *testing.T) {
	for _, args := range [][]string{{"--filter.path", "flag"}, {"--filter", "{path: flag}"}} {
		cmd, filter := filterCommand()
		parsed := runCommand(t, cmd.Flags, args...)
		require.NoError(t, ApplyStdinDataToFlags(parsed, map[string]any{
			"filter": map[string]any{"path": "piped", "limit": uint64(9)},
		}))
		assert.Equal(t, map[string]any{"path": "flag", "limit": int64(9)}, filter.Get())
	}
}

func TestApplyStdinDataToFlagsIgnoresANonObjectUnderTheOuterKey(t *testing.T) {
	cmd, filter := filterCommand()
	parsed := runCommand(t, cmd.Flags)
	require.NoError(t, ApplyStdinDataToFlags(parsed, map[string]any{"filter": "scalar"}))
	assert.False(t, filter.IsSet())
}

func TestAnExplicitNullOuterFlagWinsOverPipedData(t *testing.T) {
	piped := map[string]any{"filter": map[string]any{"path": "piped", "limit": uint64(9)}}

	cmd, filter := filterCommand()
	parsed := runCommand(t, cmd.Flags, "--filter", "null")
	require.NoError(t, ApplyStdinDataToFlags(parsed, piped))
	assert.True(t, filter.IsSet())
	assert.Nil(t, filter.Get())

	untyped := &Flag[any]{Name: "filter", BodyPath: "filter"}
	cmd = WithInnerFlags(cli.Command{Flags: []cli.Flag{untyped}}, map[string][]HasOuterFlag{
		"filter": {&InnerFlag[string]{Name: "filter.path", InnerField: "path"}},
	})
	parsed = runCommand(t, cmd.Flags, "--filter", "null")
	require.NoError(t, ApplyStdinDataToFlags(parsed, piped))
	assert.True(t, untyped.IsSet())
	assert.Nil(t, untyped.Get())
}

func TestInnerFlagValidatorRejectsAValue(t *testing.T) {
	outer := &Flag[map[string]any]{Name: "filter"}
	inner := &InnerFlag[int64]{
		Name: "filter.limit", InnerField: "limit", OuterFlag: outer,
		Validator: func(limit int64) error {
			if limit > 10 {
				return assert.AnError
			}
			return nil
		},
	}
	assert.ErrorIs(t, inner.Set("filter.limit", "11"), assert.AnError)
	assert.False(t, outer.IsSet())
	require.NoError(t, inner.Set("filter.limit", "10"))
	assert.Equal(t, map[string]any{"limit": int64(10)}, outer.Get())
}

func TestAPipedNullSuppliesOnlyANullableInnerFlag(t *testing.T) {
	filter := &Flag[map[string]any]{Name: "filter", BodyPath: "filter"}
	cmd := WithInnerFlags(cli.Command{Flags: []cli.Flag{filter}}, map[string][]HasOuterFlag{
		"filter": {
			&InnerFlag[int64]{Name: "filter.limit", InnerField: "limit"},
			&InnerFlag[*string]{Name: "filter.path", InnerField: "path"},
			&InnerFlag[any]{Name: "filter.extra", InnerField: "extra"},
		},
	})
	parsed := runCommand(t, cmd.Flags)
	require.NoError(t, ApplyStdinDataToFlags(parsed, map[string]any{
		"filter": map[string]any{"limit": nil, "path": nil, "extra": nil},
	}))
	assert.Equal(t, map[string]any{"path": (*string)(nil), "extra": nil}, filter.Get())
}

func TestInnerFlagsNeverChangeTheDefault(t *testing.T) {
	object := &Flag[map[string]any]{Name: "o", Default: map[string]any{"a": "default"}}
	rows := &Flag[[]map[string]any]{Name: "r", Default: []map[string]any{{"a": "default"}}}
	require.NoError(t, object.PreParse())
	require.NoError(t, rows.PreParse())
	object.SetInnerField("b", 1, OriginCommandLine)
	rows.SetInnerField("b", 1, OriginCommandLine)

	assert.Equal(t, OriginDefault, rows.OriginOf("0", "a"), "the default beside a typed field is not typed")
	assert.Equal(t, OriginCommandLine, rows.OriginOf("0", "b"))
	assert.Equal(t, OriginDefault, rows.OriginOf("0"))
	assert.Equal(t, OriginDefault, rows.OriginOf())
	assert.Equal(t, map[string]any{"a": "default", "b": 1}, object.Get())
	assert.Equal(t, []map[string]any{{"a": "default", "b": 1}}, rows.Get())
	assert.Equal(t, map[string]any{"a": "default"}, object.Default)
	assert.Equal(t, []map[string]any{{"a": "default"}}, rows.Default)
}

func TestInnerFlagsExtendAnUntypedListOfObjects(t *testing.T) {
	rows := &Flag[any]{Name: "rows"}
	inner := &InnerFlag[int64]{Name: "rows.n", InnerField: "n", OuterFlag: rows, OuterIsArrayOfObjects: true}
	require.NoError(t, rows.Set("rows", "[{a: x}]"))
	require.NoError(t, inner.Set("rows.n", "1"))
	require.NoError(t, inner.Set("rows.n", "2"))
	assert.Equal(t, []any{map[string]any{"a": "x", "n": int64(1)}, map[string]any{"n": int64(2)}}, rows.Get())

	scalars := &Flag[any]{Name: "rows"}
	require.NoError(t, scalars.Set("rows", "[1]"))
	scalars.SetInnerField("n", 1, OriginCommandLine)
	assert.Equal(t, []any{uint64(1)}, scalars.Get())
}

func TestInnerFlagsStartANewObjectAfterANilOne(t *testing.T) {
	rows := &Flag[[]map[string]any]{Name: "rows"}
	require.NoError(t, rows.Set("rows", "null"))
	rows.SetInnerField("n", 1, OriginCommandLine)
	assert.Equal(t, []map[string]any{nil, {"n": 1}}, rows.Get())
}

func TestSeedInnerCollectionLeavesOtherFlags(t *testing.T) {
	object := &Flag[map[string]any]{Name: "object"}
	object.SeedInnerCollection(false)
	assert.Nil(t, object.Get())

	untyped := &Flag[any]{Name: "untyped"}
	untyped.SeedInnerCollection(true)
	assert.Equal(t, []map[string]any{}, untyped.Get())
	assert.False(t, untyped.IsSet())
	untyped.SeedInnerCollection(false)
	assert.Equal(t, []map[string]any{}, untyped.Get())
}

func TestAPipedListOfObjectsFillsAListFlagWithInnerFields(t *testing.T) {
	piped := map[string]any{"items": []any{map[string]any{"name": "a"}, map[string]any{"name": "b"}}}
	for _, tc := range []struct {
		args []string
		want []map[string]any
	}{
		{nil, []map[string]any{{"name": "a"}, {"name": "b"}}},
		{[]string{"--item.name", "flag"}, []map[string]any{{"name": "flag"}}},
	} {
		items := &Flag[[]map[string]any]{Name: "item", QueryPath: "items"}
		cmd := WithInnerFlags(cli.Command{Flags: []cli.Flag{items}}, map[string][]HasOuterFlag{
			"item": {&InnerFlag[string]{Name: "item.name", InnerField: "name"}},
		})
		parsed := runCommand(t, cmd.Flags, tc.args...)
		require.NoError(t, ApplyStdinDataToFlags(parsed, piped))
		assert.Equal(t, tc.want, items.Get())
	}
}

func TestAPipedListFillsOnlyAnInnerFlagThatHoldsOne(t *testing.T) {
	apply := func(inner HasOuterFlag, piped any) (any, error) {
		filter := &Flag[map[string]any]{Name: "filter", BodyPath: "filter"}
		cmd := WithInnerFlags(cli.Command{Flags: []cli.Flag{filter}}, map[string][]HasOuterFlag{"filter": {inner}})
		parsed := runCommand(t, cmd.Flags)
		err := ApplyStdinDataToFlags(parsed, map[string]any{"filter": map[string]any{"x": piped}})
		return filter.Get().(map[string]any)["x"], err
	}

	days, err := apply(&InnerFlag[[]DateValue]{Name: "filter.x", InnerField: "x"}, []any{"01/02/2006", "2006-01-03"})
	require.NoError(t, err)
	assert.Equal(t, []DateValue{"2006-01-02", "2006-01-03"}, days)

	empty, err := apply(&InnerFlag[[]string]{Name: "filter.x", InnerField: "x"}, []any{})
	require.NoError(t, err)
	assert.Equal(t, []string{}, empty)

	_, err = apply(&InnerFlag[[]int64]{Name: "filter.x", InnerField: "x"}, []any{uint64(1), "two"})
	require.ErrorContains(t, err, "--filter.x")
	assert.ErrorContains(t, err, "element 2")

	for _, piped := range []any{[]any{"a"}, map[string]any{"a": "b"}} {
		value, err := apply(&InnerFlag[string]{Name: "filter.x", InnerField: "x"}, piped)
		assert.ErrorContains(t, err, "--filter.x")
		assert.Nil(t, value)
	}
}

func TestAnInnerFlagKeepsThePipedType(t *testing.T) {
	filter := &Flag[map[string]any]{Name: "filter", BodyPath: "filter"}
	cmd := WithInnerFlags(cli.Command{Flags: []cli.Flag{filter}}, map[string][]HasOuterFlag{
		"filter": {
			&InnerFlag[any]{Name: "filter.version", InnerField: "version"},
			&InnerFlag[*string]{Name: "filter.word", InnerField: "word"},
			&InnerFlag[[]string]{Name: "filter.tags", InnerField: "tags"},
		},
	})
	require.NoError(t, pipe(t, `filter: {version: "1.0", word: "null", tags: solo}`, cmd.Flags...))
	assert.Equal(t, map[string]any{"version": "1.0", "word": Ptr("null"), "tags": []string{"solo"}}, filter.Get())

	count := &InnerFlag[int64]{Name: "filter.count", InnerField: "count"}
	filter = &Flag[map[string]any]{Name: "filter", BodyPath: "filter"}
	cmd = WithInnerFlags(cli.Command{Flags: []cli.Flag{filter}}, map[string][]HasOuterFlag{"filter": {count}})
	assert.ErrorContains(t, pipe(t, `filter: {count: "7"}`, cmd.Flags...), "--filter.count")
	assert.False(t, filter.IsSet())
}

func TestAMixedObjectKeepsTheOriginOfEachField(t *testing.T) {
	for _, args := range [][]string{{"--filter.path", "@typed"}, {"--filter", `{path: "@typed"}`}} {
		filter := &Flag[map[string]any]{Name: "filter", BodyPath: "filter"}
		cmd := WithInnerFlags(cli.Command{Flags: []cli.Flag{filter}}, map[string][]HasOuterFlag{
			"filter": {
				&InnerFlag[string]{Name: "filter.path", InnerField: "path"},
				&InnerFlag[any]{Name: "filter.extra", InnerField: "extra", DataAliases: []string{"more"}},
			},
		})
		parsed := runCommand(t, cmd.Flags, args...)
		require.NoError(t, ApplyStdinDataToFlags(parsed, map[string]any{
			"filter": map[string]any{"path": "@piped", "more": []any{map[string]any{"note": "@piped"}}},
		}))

		assert.Equal(t, map[string]any{"path": "@typed", "extra": []any{map[string]any{"note": "@piped"}}}, filter.Get())
		assert.Equal(t, OriginCommandLine, filter.OriginOf("path"))
		assert.Equal(t, OriginPiped, filter.OriginOf("extra", "0", "note"))
		assert.Equal(t, OriginPiped, filter.OriginOf(), "an object with a piped part is not typed as a whole")
	}
}

func TestATypedListTakesNoPipedInnerField(t *testing.T) {
	build := func() (*Flag[[]map[string]any], cli.Command) {
		items := &Flag[[]map[string]any]{Name: "item", BodyPath: "items"}
		return items, WithInnerFlags(cli.Command{Flags: []cli.Flag{items}}, map[string][]HasOuterFlag{
			"item": {
				&InnerFlag[string]{Name: "item.name", InnerField: "name"},
				&InnerFlag[string]{Name: "item.note", InnerField: "note"},
			},
		})
	}
	piped := map[string]any{"items": map[string]any{"name": "@piped", "note": "@piped"}}

	items, cmd := build()
	require.NoError(t, ApplyStdinDataToFlags(runCommand(t, cmd.Flags), piped))
	assert.Equal(t, []map[string]any{{"name": "@piped", "note": "@piped"}}, items.Get())
	assert.Equal(t, OriginPiped, items.OriginOf("0", "note"))

	for _, args := range [][]string{{"--item.name", "@typed"}, {"--item", `{name: "@typed"}`}} {
		items, cmd = build()
		require.NoError(t, ApplyStdinDataToFlags(runCommand(t, cmd.Flags, args...), piped))
		assert.Equal(t, []map[string]any{{"name": "@typed"}}, items.Get(), "a typed list wins over the piped object")
		assert.Equal(t, OriginCommandLine, items.OriginOf("0", "name"))
	}
}

func TestATypedOuterValueReplacesTheOriginOfItsFields(t *testing.T) {
	filter := &Flag[map[string]any]{Name: "filter"}
	require.NoError(t, filter.setPiped(map[string]any{"a": "@piped"}))
	require.NoError(t, filter.Set("filter", `{a: "@typed"}`))
	assert.Equal(t, OriginCommandLine, filter.OriginOf("a"))

	filter = &Flag[map[string]any]{Name: "filter", Default: map[string]any{"a": "@default"}}
	require.NoError(t, filter.PreParse())
	inner := &InnerFlag[string]{Name: "filter.b", InnerField: "b", OuterFlag: filter}
	require.NoError(t, inner.Set("filter.b", "@typed"))
	assert.Equal(t, OriginDefault, filter.OriginOf("a"))
	assert.Equal(t, OriginCommandLine, filter.OriginOf("b"))
}

func TestSetInnerFieldRecordsTheOriginItIsGiven(t *testing.T) {
	for _, origin := range []Origin{OriginUnknown, OriginPiped, OriginEnvironment, Origin(99)} {
		object := &Flag[map[string]any]{Name: "object"}
		rows := &Flag[[]map[string]any]{Name: "rows"}
		require.NoError(t, object.Set("object", `{a: "@typed"}`))
		require.NoError(t, rows.Set("rows", `{a: "@typed"}`))
		object.SetInnerField("b", "@x", origin)
		rows.SetInnerField("b", "@x", origin)
		rows.SetInnerField("b", "@x", origin)

		assert.Equal(t, origin, object.OriginOf("b"))
		assert.Equal(t, origin, rows.OriginOf("0", "b"))
		assert.Equal(t, origin, rows.OriginOf("1", "b"))
		assert.Equal(t, OriginCommandLine, object.OriginOf("a"))
		assert.Equal(t, OriginCommandLine, rows.OriginOf("0", "a"))
		for _, whole := range []Origin{object.OriginOf(), rows.OriginOf(), rows.OriginOf("0"), rows.OriginOf("1")} {
			assert.NotEqual(t, OriginCommandLine, whole, "a value with a part that is not typed is not typed as a whole")
		}
	}
}

func TestAnInnerListGainsOneElementPerUse(t *testing.T) {
	outer := &Flag[map[string]any]{Name: "filter"}
	tags := &InnerFlag[[]string]{Name: "filter.tags", InnerField: "tags", OuterFlag: outer}
	at := &InnerFlag[[]DateTimeValue]{Name: "filter.at", InnerField: "at", OuterFlag: outer}
	for _, text := range []string{"a", "[b, c]", "null"} {
		require.NoError(t, tags.Set("filter.tags", text))
	}
	require.NoError(t, at.Set("filter.at", "2006-01-02 15:04:05"))
	assert.ErrorContains(t, at.Set("filter.at", "yesterday"), "not a date-time")
	require.NoError(t, at.Set("filter.at", "2006-01-02T15:04:05.5-05:00"))

	assert.Equal(t, map[string]any{
		"tags": []string{"a", "[b, c]", "null"},
		"at":   []DateTimeValue{"2006-01-02T15:04:05Z", "2006-01-02T15:04:05.5-05:00"},
	}, outer.Get())
	assert.Equal(t, OriginCommandLine, outer.OriginOf("tags", "2"))
	assert.True(t, tags.IsMultiValueFlag())
}

func TestAnInnerListAddsToTheListItsObjectHas(t *testing.T) {
	outer := &Flag[map[string]any]{Name: "filter"}
	tags := &InnerFlag[[]string]{Name: "filter.tags", InnerField: "tags", OuterFlag: outer}
	require.NoError(t, outer.Set("filter", "{tags: [a, 1], n: 2}"))
	require.NoError(t, tags.Set("filter.tags", "b"))
	assert.Equal(t, map[string]any{"tags": []any{"a", uint64(1), "b"}, "n": uint64(2)}, outer.Get())

	require.NoError(t, outer.Set("filter", "{tags: null}"))
	require.NoError(t, tags.Set("filter.tags", "b"))
	assert.Equal(t, map[string]any{"tags": []string{"b"}}, outer.Get())
}

func TestAnInnerListOfAListAddsToItsLastObject(t *testing.T) {
	rows := &Flag[[]map[string]any]{Name: "rows"}
	name := &InnerFlag[string]{Name: "rows.name", InnerField: "name", OuterFlag: rows}
	tags := &InnerFlag[[]int64]{Name: "rows.tags", InnerField: "tags", OuterFlag: rows}
	for _, use := range []func() error{
		func() error { return name.Set("", "x") },
		func() error { return tags.Set("", "1") },
		func() error { return tags.Set("", "2") },
		func() error { return name.Set("", "y") },
		func() error { return tags.Set("", "3") },
	} {
		require.NoError(t, use())
	}
	assert.Equal(t, []map[string]any{
		{"name": "x", "tags": []int64{1, 2}}, {"name": "y", "tags": []int64{3}},
	}, rows.Get())
	assert.Equal(t, OriginCommandLine, rows.OriginOf("0", "tags", "1"))
}

func TestANullableInnerListFollowsTheNullRulesOfAnOuterOne(t *testing.T) {
	build := func() (*Flag[map[string]any], *InnerFlag[[]string]) {
		outer := &Flag[map[string]any]{Name: "filter", BodyPath: "filter"}
		return outer, &InnerFlag[[]string]{Name: "filter.tags", InnerField: "tags", OuterFlag: outer, Nullable: true}
	}
	outer, tags := build()
	require.NoError(t, tags.Set("", "null"))
	assert.Equal(t, map[string]any{"tags": nil}, outer.Get())
	assert.ErrorIs(t, tags.Set("", "a"), errNullList)

	outer, tags = build()
	require.NoError(t, tags.Set("", `"null"`))
	assert.ErrorIs(t, tags.Set("", "null"), errNullList)
	assert.Equal(t, map[string]any{"tags": []string{"null"}}, outer.Get())

	outer, tags = build()
	require.NoError(t, ApplyStdinDataToFlags(runCommand(t, []cli.Flag{outer, tags}),
		map[string]any{"filter": map[string]any{"tags": nil}}))
	assert.Equal(t, map[string]any{"tags": nil}, outer.Get())
}
