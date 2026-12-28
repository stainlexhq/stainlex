package cmd

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"mime"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"stainlex.invalid/cli/internal/apiquery"
	"stainlex.invalid/cli/internal/requestflag"
	"stainlex.invalid/runtime/option"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/urfave/cli/v3"
)

// sentRequest is what the API received.
type sentRequest struct {
	query  url.Values
	header http.Header
	body   string
}

// testCall is one run of a command.
type testCall struct {
	flags       []cli.Flag
	args        []string
	piped       string // what is piped to it; empty for a pipe with nothing in it
	kind        BodyContentType
	metadata    map[string]any
	ignoreStdin bool
}

// options parses the arguments as a generated command does, and returns its request options.
func (c testCall) options(t *testing.T) ([]option.RequestOption, error) {
	t.Helper()
	var options []option.RequestOption
	var optionsErr error
	leaf := &cli.Command{
		Name: "create", Flags: c.flags, Metadata: c.metadata,
		Action: func(_ context.Context, cmd *cli.Command) error {
			options, optionsErr = flagOptions(cmd, apiquery.NestedQueryFormatBrackets,
				apiquery.ArrayQueryFormatRepeat, c.kind, c.ignoreStdin)
			return nil
		},
	}
	root := &cli.Command{
		Name: "acme", Reader: strings.NewReader(c.piped), Writer: io.Discard, ErrWriter: io.Discard,
		Flags: []cli.Flag{&cli.BoolFlag{Name: "debug"}}, Commands: []*cli.Command{leaf},
	}
	require.NoError(t, root.Run(context.Background(), append([]string{"acme"}, c.args...)))
	return options, optionsErr
}

// send runs the command and returns the request the API received.
func (c testCall) send(t *testing.T) sentRequest {
	t.Helper()
	options, err := c.options(t)
	require.NoError(t, err)
	var sent sentRequest
	server := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, request *http.Request) {
		body, err := io.ReadAll(request.Body)
		assert.NoError(t, err)
		sent = sentRequest{request.URL.Query(), request.Header, string(body)}
	}))
	defer server.Close()
	response, err := option.Send(server.URL, options...)
	require.NoError(t, err)
	require.NoError(t, response.Body.Close())
	return sent
}

// fail runs the command and returns its error.
func (c testCall) fail(t *testing.T) string {
	t.Helper()
	options, err := c.options(t)
	require.Error(t, err)
	assert.Nil(t, options)
	return err.Error()
}

// writeFile writes a file to a new folder and returns its path.
func writeFile(t *testing.T, name string, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	require.NoError(t, os.WriteFile(path, []byte(content), 0o600))
	return path
}

// itemFlags are the flags of a command that has one parameter of each kind.
func itemFlags() []cli.Flag {
	filter := &requestflag.Flag[map[string]any]{Name: "filter", BodyPath: "filter"}
	items := &requestflag.Flag[[]map[string]any]{Name: "item", BodyPath: "items"}
	return requestflag.WithInnerFlags(cli.Command{Flags: []cli.Flag{
		&requestflag.Flag[string]{Name: "id", PathParam: "id"},
		&requestflag.Flag[[]string]{Name: "tag", QueryPath: "tags"},
		&requestflag.Flag[map[string]any]{Name: "where", QueryPath: "where"},
		&requestflag.Flag[string]{Name: "trace", HeaderPath: "X-Trace"},
		&requestflag.Flag[*string]{Name: "name", BodyPath: "name", DataAliases: []string{"label"}},
		&requestflag.Flag[[]string]{Name: "note", BodyPath: "notes"},
		&requestflag.Flag[any]{Name: "meta", BodyPath: "meta"},
		filter,
		items,
	}}, map[string][]requestflag.HasOuterFlag{
		"filter": {
			&requestflag.InnerFlag[string]{Name: "filter.path", InnerField: "path", DataAliases: []string{"attributePath"}},
			&requestflag.InnerFlag[int64]{Name: "filter.limit", InnerField: "limit"},
		},
		"item": {&requestflag.InnerFlag[string]{Name: "item.name", InnerField: "name", DataAliases: []string{"title"}}},
	}).Flags
}

func TestLetsAFlagWinOverTheSameStdinKey(t *testing.T) {
	sent := testCall{
		flags: itemFlags(), kind: ApplicationJSON,
		args:  []string{"create", "--name", "flag", "--tag", "flag"},
		piped: `{"name": "piped", "tags": ["piped"], "X-Trace": "piped", "notes": ["piped"]}`,
	}.send(t)
	assert.JSONEq(t, `{"name": "flag", "notes": ["piped"]}`, sent.body)
	assert.Equal(t, url.Values{"tags": {"flag"}}, sent.query)
	assert.Equal(t, "piped", sent.header.Get("X-Trace"))
	assert.Equal(t, "application/json", sent.header.Get("Content-Type"))
}

func TestPipedAndTypedFieldsOfAnObjectAreMerged(t *testing.T) {
	for _, args := range [][]string{{"--filter.path", "flag"}, {"--filter", "{path: flag}"}} {
		sent := testCall{
			flags: itemFlags(), kind: ApplicationJSON, args: append([]string{"create"}, args...),
			piped: `{filter: {attributePath: piped, limit: 3, mode: {deep: [1]}}, meta: {a: 1}}`,
		}.send(t)
		assert.JSONEq(t, `{"filter": {"path": "flag", "limit": 3, "mode": {"deep": [1]}}, "meta": {"a": 1}}`, sent.body)
	}

	deep := testCall{
		flags: itemFlags(), kind: ApplicationJSON, args: []string{"create", "--meta", "{a: {x: 1}}"},
		piped: `{meta: {a: {x: 0, y: 2}, b: 3}}`,
	}.send(t)
	assert.JSONEq(t, `{"meta": {"a": {"x": 1, "y": 2}, "b": 3}}`, deep.body)
}

func TestAnExplicitNullStaysNull(t *testing.T) {
	sent := testCall{
		flags: itemFlags(), kind: ApplicationJSON,
		args:  []string{"create", "--filter", "null", "--name", "null"},
		piped: `{filter: {path: piped}, name: piped, meta: null}`,
	}.send(t)
	assert.JSONEq(t, `{"filter": null, "name": null, "meta": null}`, sent.body)
}

func TestAliasesApplyToEachPipedElement(t *testing.T) {
	sent := testCall{
		flags: itemFlags(), kind: ApplicationJSON, args: []string{"create"},
		piped: `{label: x, items: [{title: a, extra: 1}, {name: b}]}`,
	}.send(t)
	assert.JSONEq(t, `{"name": "x", "items": [{"name": "a", "extra": 1}, {"name": "b"}]}`, sent.body)

	single := testCall{
		flags: itemFlags(), kind: ApplicationJSON, args: []string{"create"}, piped: `{items: {title: a, extra: 1}, notes: n}`,
	}.send(t)
	assert.JSONEq(t, `{"items": [{"name": "a", "extra": 1}], "notes": ["n"]}`, single.body)
}

func TestATypedElementWinsOverTheWholePipedList(t *testing.T) {
	sent := testCall{
		flags: itemFlags(), kind: ApplicationJSON, args: []string{"create", "--item.name", "flag"},
		piped: `{items: [{name: a}, {name: b}]}`,
	}.send(t)
	assert.JSONEq(t, `{"items": [{"name": "flag"}]}`, sent.body)
}

func TestAPipedKeyThatIsNoParameterIsAnError(t *testing.T) {
	call := testCall{
		flags: itemFlags(), kind: ApplicationJSON, args: []string{"create"}, piped: `{nme: x, zip: 1, name: y}`,
		metadata: map[string]any{refusesExtraFields: true},
	}
	message := call.fail(t)
	assert.Contains(t, message, `"nme", "zip"`)
	assert.Contains(t, message, "it takes: id, tags, where, X-Trace, name")

	call.metadata = map[string]any{allowsExtraFields: true}
	for _, kind := range []BodyContentType{EmptyBody, ApplicationOctetStream} {
		call.kind = kind
		assert.Contains(t, call.fail(t), `"nme"`, "a request without fields has nowhere to send it")
	}
}

func TestAPipedKeyTheSpecDoesNotNameIsSentWithANote(t *testing.T) {
	call := testCall{
		flags: itemFlags(), kind: ApplicationJSON, args: []string{"create"}, piped: `{"n\u001bme": x, zip: 1, name: y}`,
	}
	want := `{"n\u001bme": "x", "zip": 1, "name": "y"}`
	for _, metadata := range []map[string]any{nil, {refusesExtraFields: false}} {
		call.metadata = metadata
		note := captureStderr(t, func() { assert.JSONEq(t, want, call.send(t).body) })
		assert.Equal(t, 1, strings.Count(note, "\n"), "one note for all the keys")
		assert.Contains(t, note, `"n\x1bme", "zip"`)
		assert.NotContains(t, note, "name")
	}

	call.metadata = map[string]any{allowsExtraFields: true}
	assert.Empty(t, captureStderr(t, func() { assert.JSONEq(t, want, call.send(t).body) }))

	call.metadata, call.piped = nil, "name: y"
	assert.Empty(t, captureStderr(t, func() { call.send(t) }), "nothing to note")

	whole := testCall{
		flags: []cli.Flag{&requestflag.Flag[any]{Name: "body", BodyRoot: true}}, kind: ApplicationJSON,
		args: []string{"create"}, piped: "a: 1",
	}
	assert.Empty(t, captureStderr(t, func() { assert.JSONEq(t, `{"a": 1}`, whole.send(t).body) }),
		"the keys of a whole body are the user's own")
}

func TestTwoPipedKeysOfOneParameterAreAnError(t *testing.T) {
	for _, piped := range []string{
		`{name: a, label: b}`, `{filter: {path: a, attributePath: b}}`, `{items: [{name: a}, {name: a, title: b}]}`,
	} {
		message := testCall{flags: itemFlags(), kind: ApplicationJSON, args: []string{"create"}, piped: piped}.fail(t)
		assert.Contains(t, message, "both set --", piped)
	}
}

func TestPathQueryAndHeaderKeysStayOutOfTheBody(t *testing.T) {
	flags := itemFlags()
	sent := testCall{
		flags: flags, kind: ApplicationJSON, args: []string{"create", "--id", "flag"},
		piped: `{id: piped, tags: [a, b], where: {x: {y: 1}}, X-Trace: t, name: n}`,
	}.send(t)
	assert.JSONEq(t, `{"name": "n"}`, sent.body)
	assert.Equal(t, url.Values{"tags": {"a", "b"}, "where[x][y]": {"1"}}, sent.query)
	assert.Equal(t, "t", sent.header.Get("X-Trace"))
	assert.Equal(t, "flag", flags[0].Get())
}

func TestRefusesToMergeFlagsIntoANonMapBody(t *testing.T) {
	root := func() []cli.Flag {
		return []cli.Flag{
			&requestflag.Flag[any]{Name: "body", BodyRoot: true},
			&requestflag.Flag[string]{Name: "name", BodyPath: "name"},
		}
	}
	assert.JSONEq(t, `[1, 2]`, testCall{flags: root(), kind: ApplicationJSON, args: []string{"create"}, piped: "[1, 2]"}.send(t).body)
	for _, args := range [][]string{{"--name", "x"}, {"--body", "[3]"}} {
		call := testCall{flags: root(), kind: ApplicationJSON, args: append([]string{"create"}, args...), piped: "[1, 2]"}
		assert.Contains(t, call.fail(t), "cannot be combined")
	}
	assert.Contains(t, testCall{
		flags: root(), kind: ApplicationJSON, args: []string{"create", "--body", "[3]"}, piped: "{a: 1}",
	}.fail(t), "cannot be combined")
	assert.JSONEq(t, `{"a": 1, "b": 2}`, testCall{
		flags: root(), kind: ApplicationJSON, args: []string{"create", "--body", "{b: 2}"}, piped: "{a: 1, b: 1}",
	}.send(t).body)

	assert.Contains(t, testCall{
		flags: itemFlags(), kind: ApplicationJSON, args: []string{"create"}, piped: "[1]",
	}.fail(t), "must be an object")
}

func TestSendsABinaryFileAsBase64AndTextAsAString(t *testing.T) {
	text, binary := writeFile(t, "a.txt", "héllo\n"), writeFile(t, "a.bin", "\x00\xff")
	encode := func(content string) string { return base64.StdEncoding.EncodeToString([]byte(content)) }
	for reference, want := range map[string]string{
		"@" + text: "héllo\n", "@" + binary: encode("\x00\xff"),
		"@file://" + text: "héllo\n", "@data://" + text: encode("héllo\n"),
	} {
		sent := testCall{flags: itemFlags(), kind: ApplicationJSON, args: []string{"create", "--name", reference}}.send(t)
		body := map[string]string{}
		require.NoError(t, json.Unmarshal([]byte(sent.body), &body))
		assert.Equal(t, want, body["name"], reference)
	}
	call := testCall{flags: itemFlags(), kind: ApplicationJSON, args: []string{"create", "--name", "@file://" + binary}}
	assert.Contains(t, call.fail(t), "not text")
}

func TestATypedReferenceIsReadAtEveryDepth(t *testing.T) {
	path := filepath.ToSlash(writeFile(t, "a.txt", "content"))
	sent := testCall{flags: itemFlags(), kind: ApplicationJSON, args: []string{
		"create", "--meta", `{a: ["@` + path + `"]}`, "--note", "x", "--note", "@" + path, "--filter.path", "@" + path,
		"--tag", "@" + path, "--trace", "@" + path,
	}}.send(t)
	assert.JSONEq(t, `{"meta": {"a": ["content"]}, "notes": ["x", "content"], "filter": {"path": "content"}}`, sent.body)
	assert.Equal(t, "content", sent.query.Get("tags"))
	assert.Equal(t, "content", sent.header.Get("X-Trace"))
}

func TestAHeaderFromAFileLosesItsLastLineEnd(t *testing.T) {
	path := writeFile(t, "token", "secret\r\n")
	sent := testCall{flags: itemFlags(), args: []string{"create", "--trace", "@" + path}}.send(t)
	assert.Equal(t, "secret", sent.header.Get("X-Trace"))
}

func TestEscapesALeadingAt(t *testing.T) {
	sent := testCall{
		flags: itemFlags(), kind: ApplicationJSON, args: []string{"create", "--name", `\@acme`, "--note", "@", "--note", `a\@b`},
	}.send(t)
	assert.JSONEq(t, `{"name": "@acme", "notes": ["@", "a\\@b"]}`, sent.body)

	message := testCall{flags: itemFlags(), kind: ApplicationJSON, args: []string{"create", "--name", "@no-such-file"}}.fail(t)
	assert.Contains(t, message, "--name")
	assert.Contains(t, message, "no-such-file")
	assert.Contains(t, message, `\@`)
	folder := testCall{flags: itemFlags(), kind: ApplicationJSON, args: []string{"create", "--name", "@" + t.TempDir()}}.fail(t)
	assert.Contains(t, folder, "is a folder")
}

func TestPipedDataNeverReadsAFile(t *testing.T) {
	path := filepath.ToSlash(writeFile(t, "secret.txt", "SECRET"))
	reference := "@" + path
	piped, err := json.Marshal(map[string]any{
		"id": reference, "tags": []any{reference}, "where": map[string]any{"a": []any{reference}}, "X-Trace": reference,
		"name": reference, "notes": []any{"x", reference}, "meta": map[string]any{"a": []any{map[string]any{"b": reference}}},
		"filter": map[string]any{"attributePath": reference, "other": reference},
		"items":  []any{map[string]any{"title": reference}}, "extra": `\` + reference,
	})
	require.NoError(t, err)
	for _, kind := range []BodyContentType{ApplicationJSON, FormURLEncoded, MultipartFormEncoded} {
		sent := testCall{
			flags: itemFlags(), kind: kind, metadata: map[string]any{allowsExtraFields: true}, piped: string(piped),
			args: []string{"create", "--filter.limit", "1"},
		}.send(t)
		decoded, err := url.QueryUnescape(sent.body)
		require.NoError(t, err)
		assert.NotContains(t, decoded, "SECRET")
		assert.Equal(t, 7, strings.Count(decoded, reference), "each reference is sent as its text")
		assert.Contains(t, decoded, `\`)
		assert.Equal(t, reference, sent.query.Get("tags"))
		assert.Equal(t, reference, sent.query.Get("where[a]"))
		assert.Equal(t, reference, sent.header.Get("X-Trace"))
	}
}

func TestEnvironmentAndDefaultsNeverReadAFile(t *testing.T) {
	path := writeFile(t, "secret.txt", "SECRET")
	t.Setenv("FLAGOPTIONS_TEST", "@"+path)
	t.Setenv("FLAGOPTIONS_TEST_FILE", path)
	flags := func() []cli.Flag {
		return []cli.Flag{
			&requestflag.Flag[string]{Name: "env", BodyPath: "env", Sources: cli.EnvVars("FLAGOPTIONS_TEST")},
			&requestflag.Flag[string]{Name: "kind", BodyPath: "kind", Default: "@" + path, Const: true},
			&requestflag.Flag[string]{Name: "file", BodyPath: "file", FileInput: true},
		}
	}
	sent := testCall{flags: flags(), kind: MultipartFormEncoded, args: []string{"create"}}.send(t)
	assert.NotContains(t, sent.body, "SECRET")
	assert.Equal(t, 2, strings.Count(sent.body, "@"+path))

	fromEnv := flags()
	fromEnv[2].(*requestflag.Flag[string]).Sources = cli.EnvVars("FLAGOPTIONS_TEST_FILE")
	assert.Contains(t, testCall{flags: fromEnv, kind: MultipartFormEncoded, args: []string{"create"}}.fail(t), "command line")

	piped, err := json.Marshal(map[string]string{"file": path})
	require.NoError(t, err)
	message := testCall{flags: flags(), kind: MultipartFormEncoded, args: []string{"create"}, piped: string(piped)}.fail(t)
	assert.Contains(t, message, "--file")
	assert.Contains(t, message, "command line")
}

func TestAPipedValueReplacesAConstantButAFlagDoesNotLose(t *testing.T) {
	flags := func() []cli.Flag {
		return []cli.Flag{
			&requestflag.Flag[string]{Name: "kind", BodyPath: "kind", Default: "fixed", Const: true},
			&requestflag.Flag[string]{Name: "version", QueryPath: "version", Default: "1", Const: true},
		}
	}
	unset := testCall{flags: flags(), kind: ApplicationJSON, args: []string{"create"}}.send(t)
	assert.JSONEq(t, `{"kind": "fixed"}`, unset.body)
	assert.Equal(t, "1", unset.query.Get("version"))

	piped := testCall{flags: flags(), kind: ApplicationJSON, args: []string{"create"}, piped: `{kind: a, version: "2"}`}.send(t)
	assert.JSONEq(t, `{"kind": "a"}`, piped.body)
	assert.Equal(t, "2", piped.query.Get("version"))
}

func TestNamesEveryMissingRequiredFlag(t *testing.T) {
	flags := func() []cli.Flag {
		return []cli.Flag{
			&requestflag.Flag[string]{Name: "id", PathParam: "id", Required: true},
			&requestflag.Flag[string]{Name: "name", BodyPath: "name", Required: true, DataAliases: []string{"label"}},
		}
	}
	assert.Equal(t, "Required flags \"id\", \"name\" not set\nRun 'acme create --help' for usage",
		testCall{flags: flags(), kind: ApplicationJSON, args: []string{"create"}}.fail(t))
	assert.Contains(t, testCall{flags: flags(), kind: ApplicationJSON, args: []string{"create"}, piped: "label: x"}.fail(t),
		`Required flag "id" not set`)
	assert.JSONEq(t, `{"name": "x"}`, testCall{
		flags: flags(), kind: ApplicationJSON, args: []string{"create", "--id", "1"}, piped: "label: x",
	}.send(t).body)
}

func TestSendsNoBodyWithoutValues(t *testing.T) {
	for _, kind := range []BodyContentType{EmptyBody, ApplicationJSON, FormURLEncoded, MultipartFormEncoded, ApplicationOctetStream} {
		sent := testCall{flags: itemFlags(), kind: kind, args: []string{"create"}}.send(t)
		assert.Empty(t, sent.body)
		assert.Empty(t, sent.header.Get("Content-Type"))
	}
}

func TestPipedDataIsOneDocumentOfYAMLOrJSON(t *testing.T) {
	call := testCall{flags: itemFlags(), kind: ApplicationJSON, args: []string{"create"}}
	for piped, want := range map[string]string{
		"{name: a": "not valid YAML or JSON", "name: a\n---\nname: b": "more than one document",
		"name: a\nname: b": "already defined", "\xff\xfe": "not text",
	} {
		call.piped = piped
		assert.Contains(t, call.fail(t), want, piped)
	}
	call.piped = "\ufeff{\"name\": \"1.0\", \"meta\": 1.5}"
	assert.Equal(t, `{"meta":1.5,"name":"1.0"}`, call.send(t).body, "a piped value keeps its type")

	call.piped, call.ignoreStdin = "{name: a", true
	assert.Empty(t, call.send(t).body)
}

func TestFormBodiesFollowTheQueryFormats(t *testing.T) {
	sent := testCall{
		flags: itemFlags(), kind: FormURLEncoded, args: []string{"create", "--note", "a b", "--note", "c", "--filter.path", "p"},
	}.send(t)
	assert.Equal(t, "application/x-www-form-urlencoded", sent.header.Get("Content-Type"))
	assert.Equal(t, "filter%5Bpath%5D=p&notes=a+b&notes=c", sent.body)
}

// readParts reads a multipart body as `name|file name|content` lines.
func readParts(t *testing.T, sent sentRequest) []string {
	t.Helper()
	_, parameters, err := mime.ParseMediaType(sent.header.Get("Content-Type"))
	require.NoError(t, err)
	form := multipart.NewReader(strings.NewReader(sent.body), parameters["boundary"])
	var parts []string
	for {
		part, err := form.NextPart()
		if err == io.EOF {
			return parts
		}
		require.NoError(t, err)
		content, err := io.ReadAll(part)
		require.NoError(t, err)
		parts = append(parts, strings.Join([]string{part.FormName(), part.FileName(), string(content)}, "|"))
	}
}

// uploadFlags are the flags of a command that sends files.
func uploadFlags() []cli.Flag {
	return []cli.Flag{
		&requestflag.Flag[string]{Name: "file", BodyPath: "file", FileInput: true},
		&requestflag.Flag[[]string]{Name: "page", BodyPath: "pages", FileInput: true},
		&requestflag.Flag[string]{Name: "purpose", BodyPath: "purpose"},
	}
}

func TestMultipartBodiesSendFiles(t *testing.T) {
	path := writeFile(t, "a.bin", "\x00raw")
	sent := testCall{flags: uploadFlags(), kind: MultipartFormEncoded, args: []string{
		"create", "--file", path, "--page", path, "--page", path, "--purpose", "@file://" + path,
	}, piped: "purpose: piped"}.send(t)
	assert.Equal(t, []string{"file|a.bin|\x00raw", "pages|a.bin|\x00raw", "pages|a.bin|\x00raw", "purpose||\x00raw"}, readParts(t, sent))

	reference := testCall{flags: uploadFlags(), kind: MultipartFormEncoded, args: []string{"create", "--purpose", "@" + path}}.send(t)
	assert.Equal(t, []string{"purpose|a.bin|\x00raw"}, readParts(t, reference))
}

func TestADashReadsAFileFromStandardInputOnce(t *testing.T) {
	sent := testCall{
		flags: uploadFlags(), kind: MultipartFormEncoded, args: []string{"create", "--file", "-"}, piped: "{not yaml",
	}.send(t)
	assert.Equal(t, []string{"file|anonymous_file|{not yaml"}, readParts(t, sent))

	twice := testCall{flags: uploadFlags(), kind: MultipartFormEncoded, args: []string{"create", "--file", "-", "--page", "-"}}
	assert.Contains(t, twice.fail(t), "only one file")
	empty := testCall{flags: uploadFlags(), kind: MultipartFormEncoded, args: []string{"create", "--file", ""}}
	assert.Contains(t, empty.fail(t), "path is empty")
}

func TestAnOctetStreamIsTheFileItself(t *testing.T) {
	flags := func() []cli.Flag {
		return []cli.Flag{
			&requestflag.Flag[string]{Name: "id", PathParam: "id"},
			&requestflag.Flag[string]{Name: "file", BodyRoot: true, FileInput: true, Required: true},
		}
	}
	path := writeFile(t, "a.bin", "\x00raw")
	sent := testCall{flags: flags(), kind: ApplicationOctetStream, args: []string{"create", "--file", path}, piped: "id: 1"}.send(t)
	assert.Equal(t, "\x00raw", sent.body)
	assert.Equal(t, "application/octet-stream", sent.header.Get("Content-Type"))

	stdin := testCall{flags: flags(), kind: ApplicationOctetStream, args: []string{"create", "--file", "-"}, piped: "raw: ["}.send(t)
	assert.Equal(t, "raw: [", stdin.body)
	assert.Contains(t, testCall{flags: flags(), kind: ApplicationOctetStream, args: []string{"create"}, piped: "raw"}.fail(t),
		"must be an object")
}

func TestALargeFileIsStreamed(t *testing.T) {
	const size = 256 << 20
	path := writeFile(t, "large.bin", "")
	require.NoError(t, os.Truncate(path, size))
	server := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, request *http.Request) {
		received, err := io.Copy(io.Discard, request.Body)
		assert.NoError(t, err)
		assert.GreaterOrEqual(t, received, int64(size))
	}))
	defer server.Close()
	for _, kind := range []BodyContentType{MultipartFormEncoded, ApplicationOctetStream} {
		flag := &requestflag.Flag[string]{Name: "file", BodyPath: "file", FileInput: true}
		if kind == ApplicationOctetStream {
			flag = &requestflag.Flag[string]{Name: "file", BodyRoot: true, FileInput: true}
		}
		var before, after runtime.MemStats
		runtime.ReadMemStats(&before)
		options, err := testCall{flags: []cli.Flag{flag}, kind: kind, args: []string{"create", "--file", path}}.options(t)
		require.NoError(t, err)
		response, err := option.Send(server.URL, options...)
		require.NoError(t, err)
		require.NoError(t, response.Body.Close())
		runtime.ReadMemStats(&after)
		assert.Less(t, after.TotalAlloc-before.TotalAlloc, uint64(8<<20), "bytes allocated for a 256 MB file")
	}
	require.NoError(t, os.Remove(path), "the file is closed after it is sent")
}

func TestAnUnsentMultipartBodyLetsGoOfItsFiles(t *testing.T) {
	path := writeFile(t, "a.txt", "x")
	call := testCall{flags: uploadFlags(), kind: MultipartFormEncoded, args: []string{"create", "--file", path, "--page", "no-such"}}
	assert.Contains(t, call.fail(t), "--page")
	require.NoError(t, os.Remove(path))
}

func TestDebugLogsTheRequestWithoutCredentials(t *testing.T) {
	var logged bytes.Buffer
	previous := log.Writer()
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(previous) })

	call := testCall{flags: []cli.Flag{
		&requestflag.Flag[string]{Name: "key", HeaderPath: "X-Stub-Key"},
		&requestflag.Flag[bool]{Name: "debug", BodyPath: "debug"},
	}, kind: ApplicationJSON, args: []string{"--debug", "create", "--key", "secret"}}
	call.send(t)
	assert.Contains(t, logged.String(), "X-Stub-Key: <REDACTED>")
	assert.NotContains(t, logged.String(), "secret")

	logged.Reset()
	call.args = []string{"create", "--key", "secret", "--debug"}
	assert.JSONEq(t, `{"debug": true}`, call.send(t).body, "a command's own --debug is not the global one")
	assert.Empty(t, logged.String())
}

func TestSendsNullForANullableList(t *testing.T) {
	flags := func() []cli.Flag {
		return []cli.Flag{&requestflag.Flag[[]string]{Name: "tags", BodyPath: "tags", Nullable: true}}
	}
	for _, call := range []testCall{
		{args: []string{"create", "--tags", "null"}},
		{args: []string{"create"}, piped: `{"tags": null}`},
		{args: []string{"create", "--tags", "null"}, piped: `{"tags": ["a"]}`},
	} {
		call.flags, call.kind = flags(), ApplicationJSON
		assert.JSONEq(t, `{"tags": null}`, call.send(t).body)
	}
	text := testCall{flags: flags(), kind: ApplicationJSON, args: []string{"create", "--tags", `"null"`}}
	assert.JSONEq(t, `{"tags": ["null"]}`, text.send(t).body)
	empty := testCall{flags: flags(), kind: ApplicationJSON, args: []string{"create"}, piped: `{"tags": []}`}
	assert.JSONEq(t, `{"tags": []}`, empty.send(t).body)
}

func TestSendsNullForANullableListOfFiles(t *testing.T) {
	flags := []cli.Flag{&requestflag.Flag[[]string]{Name: "file", BodyPath: "files", FileInput: true, Nullable: true}}
	sent := testCall{flags: flags, kind: ApplicationJSON, args: []string{"create", "--file", "null"}}.send(t)
	assert.JSONEq(t, `{"files": null}`, sent.body)
}

func TestTypedObjectsTakeDataAliases(t *testing.T) {
	for _, args := range [][]string{
		{"--filter", "{attributePath: a}"},
		{"--filter", "{attributePath: a}", "--filter.limit", "1"},
	} {
		sent := testCall{flags: itemFlags(), kind: ApplicationJSON, args: append([]string{"create"}, args...)}.send(t)
		assert.Contains(t, sent.body, `"path":"a"`)
		assert.NotContains(t, sent.body, "attributePath")
	}
	sent := testCall{
		flags: itemFlags(), kind: ApplicationJSON,
		args:  []string{"create", "--item", "{title: a}", "--item", "{name: b}", "--filter", "{attributePath: typed}"},
		piped: `{"filter": {"path": "piped", "limit": 2}}`,
	}.send(t)
	assert.JSONEq(t, `{"items": [{"name": "a"}, {"name": "b"}], "filter": {"path": "typed", "limit": 2}}`, sent.body)

	message := testCall{
		flags: itemFlags(), kind: ApplicationJSON,
		args: []string{"create", "--filter", "{attributePath: a}", "--filter.path", "b"},
	}.fail(t)
	assert.Contains(t, message, "--filter: ")
	assert.Contains(t, message, "keep one")
}

func TestAWholeBodyTakesDataAliasesAndItsKnownFields(t *testing.T) {
	flags := requestflag.WithInnerFlags(cli.Command{Flags: []cli.Flag{
		&requestflag.Flag[map[string]any]{Name: "order", BodyRoot: true},
	}}, map[string][]requestflag.HasOuterFlag{
		"order": {&requestflag.InnerFlag[string]{Name: "order.name", InnerField: "name", DataAliases: []string{"title"}}},
	}).Flags
	call := testCall{
		flags: flags, kind: ApplicationJSON, args: []string{"create"}, piped: `{"title": "a"}`,
		metadata: map[string]any{refusesExtraFields: true},
	}
	assert.JSONEq(t, `{"name": "a"}`, call.send(t).body)
	call.piped = `{"title": "a", "other": 1}`
	assert.Contains(t, call.fail(t), `not a parameter of this command: "other" (it takes: name)`)
}

func TestSendsAWholeNumberAbove64BitsAsANumber(t *testing.T) {
	const big = "123456789012345678901234567890"
	typed := testCall{flags: itemFlags(), kind: ApplicationJSON, args: []string{"create", "--meta", "{a: " + big + "}"}}
	assert.Equal(t, `{"meta":{"a":`+big+`}}`, typed.send(t).body)
	piped := testCall{
		flags: itemFlags(), kind: ApplicationJSON, args: []string{"create"},
		piped: `{"meta": ` + big + `, "where": {"a": ` + big + `}, "id": ` + big + `}`,
	}.send(t)
	assert.Equal(t, `{"meta":`+big+`}`, piped.body)
	assert.Equal(t, big, piped.query.Get("where[a]"))
}

func TestAQueryFlagReplacesWhatTheSDKSendsEmpty(t *testing.T) {
	call := testCall{flags: itemFlags(), args: []string{"create"}, piped: `{"tags": []}`}
	options, err := call.options(t)
	require.NoError(t, err)
	request, err := option.Describe(append([]option.RequestOption{option.WithQueryAdd("tags", "")}, options...)...)
	require.NoError(t, err)
	assert.Empty(t, request.Query["tags"])
}

func TestSendsANumberAsItIsTyped(t *testing.T) {
	const text = "123456789012345678.10"
	flags := func() []cli.Flag {
		return []cli.Flag{
			&requestflag.Flag[requestflag.NumberValue]{Name: "amount", BodyPath: "amount"},
			&requestflag.Flag[*requestflag.NumberValue]{Name: "limit", BodyPath: "limit"},
			&requestflag.Flag[[]requestflag.NumberValue]{Name: "rates", BodyPath: "rates"},
			&requestflag.Flag[requestflag.NumberValue]{Name: "least", QueryPath: "least"},
		}
	}
	args := []string{"create", "--amount", text, "--limit", text, "--rates", text, "--least", text}
	sent := testCall{flags: flags(), kind: ApplicationJSON, args: args}.send(t)
	assert.Equal(t, `{"amount":`+text+`,"limit":`+text+`,"rates":[`+text+`]}`, sent.body)
	assert.Equal(t, text, sent.query.Get("least"))

	form := testCall{flags: flags(), kind: FormURLEncoded, args: args}.send(t)
	assert.Equal(t, "amount="+text+"&limit="+text+"&rates="+text, form.body)
	multipart := testCall{flags: flags(), kind: MultipartFormEncoded, args: args}.send(t)
	assert.Equal(t, 3, strings.Count(multipart.body, "\r\n"+text+"\r\n"))
}

func TestReadsTheFilesAnInnerListNames(t *testing.T) {
	path := writeFile(t, "a.txt", "content")
	flags := requestflag.WithInnerFlags(cli.Command{Flags: []cli.Flag{
		&requestflag.Flag[map[string]any]{Name: "order", BodyPath: "order"},
	}}, map[string][]requestflag.HasOuterFlag{
		"order": {&requestflag.InnerFlag[[]string]{Name: "order.notes", InnerField: "notes"}},
	}).Flags
	args := []string{"create", "--order.notes", "a", "--order.notes", "@" + path, "--order.notes", `\@b`}
	sent := testCall{flags: flags, kind: ApplicationJSON, args: args}.send(t)
	assert.JSONEq(t, `{"order": {"notes": ["a", "content", "@b"]}}`, sent.body)
}

func TestAFileFlagTakesAPathWithAnAtBeforeIt(t *testing.T) {
	folder := t.TempDir()
	t.Chdir(folder)
	for name, content := range map[string]string{"a.txt": "plain", "b.txt": "without", "@b.txt": "with"} {
		require.NoError(t, os.WriteFile(filepath.Join(folder, name), []byte(content), 0o600))
	}
	for path, want := range map[string]string{
		"a.txt": "plain", "@a.txt": "plain", "@./a.txt": "plain", "@b.txt": "with",
		"@" + filepath.Join(folder, "a.txt"): "plain",
	} {
		sent := testCall{flags: uploadFlags(), kind: MultipartFormEncoded, args: []string{"create", "--file", path}}.send(t)
		assert.Contains(t, sent.body, "\r\n\r\n"+want+"\r\n", path)
	}
	missing := testCall{flags: uploadFlags(), kind: MultipartFormEncoded, args: []string{"create", "--file", "@no-such"}}
	assert.Contains(t, missing.fail(t), "open no-such")
}

func TestSendsAJSONBodyAsTheMediaTypeOfTheSpec(t *testing.T) {
	call := testCall{flags: itemFlags(), kind: ApplicationJSON, args: []string{"create", "--name", "n"}}
	assert.Equal(t, "application/json", call.send(t).header.Get("Content-Type"))
	call.flags = itemFlags()
	call.metadata = map[string]any{bodyMediaType: "application/vnd.api+json"}
	assert.Equal(t, "application/vnd.api+json", call.send(t).header.Get("Content-Type"))
}

func TestANumberKeepsItsDigitsOnEveryRoute(t *testing.T) {
	flags := func() []cli.Flag {
		return append(itemFlags(),
			&requestflag.Flag[requestflag.NumberValue]{Name: "least", QueryPath: "least"},
			&requestflag.Flag[requestflag.NumberValue]{Name: "amount", BodyPath: "amount"})
	}
	for _, number := range []string{"0.12345678901234567890", "1.10", "1.0", "1e5", "123456789012345678901.10"} {
		body := `{"amount":` + number + `,"filter":{"rate":` + number + `},"meta":[` + number + `]}`
		for route, call := range map[string]testCall{
			"typed": {args: []string{"create", "--amount", number, "--filter", "{rate: " + number + "}",
				"--meta", "[" + number + "]", "--least", number, "--where", "{a: " + number + "}"}},
			"piped JSON": {args: []string{"create"},
				piped: strings.TrimSuffix(body, "}") + `,"least":` + number + `,"where":{"a":` + number + `}}`},
			"piped YAML": {args: []string{"create"}, piped: "amount: " + number + "\nfilter:\n  rate: " + number +
				"\nmeta:\n  - " + number + "\nleast: " + number + "\nwhere: {a: " + number + "}\n"},
		} {
			call.kind, call.flags = ApplicationJSON, flags()
			sent := call.send(t)
			assert.Equal(t, body, sent.body, route)
			assert.Equal(t, number, sent.query.Get("least"), route)
			assert.Equal(t, number, sent.query.Get("where[a]"), route)

			call.kind, call.flags = FormURLEncoded, flags()
			form, err := url.ParseQuery(call.send(t).body)
			require.NoError(t, err)
			assert.Equal(t, number, form.Get("amount"), route)
			assert.Equal(t, number, form.Get("filter[rate]"), route)
		}
	}
}

func TestPipedEmptyObjectIsTheWholeBody(t *testing.T) {
	flags := func() []cli.Flag {
		return []cli.Flag{
			&requestflag.Flag[string]{Name: "session-id", Required: true, PathParam: "session_id"},
			&requestflag.Flag[map[string]any]{Name: "body", Required: true, BodyRoot: true},
		}
	}
	id := []string{"create", "--session-id", "s1"}

	sent := testCall{flags: flags(), args: id, kind: ApplicationJSON, piped: "{}"}.send(t)
	assert.Equal(t, "{}", sent.body)
	assert.Equal(t, "application/json", sent.header.Get("Content-Type"))

	// Data that only names the path gives no body, so the body is still missing: an empty one could delete things.
	missing := testCall{flags: flags(), args: id[:1], kind: ApplicationJSON, piped: `{"session_id": "s1"}`}.fail(t)
	assert.Contains(t, missing, `Required flag "body" not set`)
}

func TestAValueTheAPIDoesNotDocumentIsSentWithAWarning(t *testing.T) {
	states := []string{"open", "paid"}
	flags := func() []cli.Flag {
		return requestflag.WithInnerFlags(cli.Command{Flags: []cli.Flag{
			&requestflag.Flag[string]{Name: "kind", PathParam: "kind", AllowedValues: states},
			&requestflag.Flag[[]string]{Name: "status", QueryPath: "status", AllowedValues: states},
			&requestflag.Flag[*string]{Name: "mode", BodyPath: "mode", AllowedValues: states},
			&requestflag.Flag[[]any]{Name: "stage", BodyPath: "stages", AllowedValues: states},
			&requestflag.Flag[requestflag.NumberValue]{Name: "rate", BodyPath: "rate", AllowedValues: []string{"1", "2.5"}},
			&requestflag.Flag[string]{Name: "type", BodyPath: "type", AllowedValues: []string{"order"}, Const: true, Default: "order"},
			&requestflag.Flag[map[string]any]{Name: "owner", BodyPath: "owner"},
			&requestflag.Flag[[]map[string]any]{Name: "item", BodyPath: "items"},
		}}, map[string][]requestflag.HasOuterFlag{
			"owner": {&requestflag.InnerFlag[string]{
				Name: "owner.state", InnerField: "state", DataAliases: []string{"condition"}, AllowedValues: states,
			}},
			"item": {&requestflag.InnerFlag[[]string]{Name: "item.states", InnerField: "states", AllowedValues: states}},
		}).Flags
	}
	file := writeFile(t, "mode.txt", "open")
	const one, each = " (one of: open, paid). It is sent as it is.\n", " (each one of: open, paid). It is sent as it is.\n"
	const warning = "Warning: %s got a value the API does not document: "
	for name, test := range map[string]struct {
		args  []string
		piped string
		flag  string // the flag the warning names; empty for no warning
		rest  string // what follows in the warning
	}{
		"documented values":           {args: []string{"--kind", "open", "--status", "open", "--status", "paid", "--mode", "paid", "--owner.state", "open"}},
		"no value":                    {args: []string{"--mode", "null"}},
		"a null in a list":            {args: []string{"--stage", "null", "--stage", "open"}},
		"a number written otherwise":  {args: []string{"--rate", "1.0"}},
		"a file that holds the value": {args: []string{"--mode", "@" + file}},
		"a path parameter":            {args: []string{"--kind", "opne"}, flag: "--kind", rest: `"opne"` + one},
		"elements of a list":          {args: []string{"--status", "a", "--status", "open", "--status", "b\x1b", "--status", "a"}, flag: "--status", rest: `"a", "b\x1b"` + each},
		"a nullable value":            {args: []string{"--mode", "opne"}, flag: "--mode", rest: `"opne"` + one},
		"a number":                    {args: []string{"--rate", "3"}, flag: "--rate", rest: `"3" (one of: 1, 2.5). It is sent as it is.` + "\n"},
		"a constant that is replaced": {args: []string{"--type", "x"}, flag: "--type", rest: `"x" (one of: order). It is sent as it is.` + "\n"},
		"a field of an object":        {args: []string{"--owner.state", "opne"}, flag: "--owner.state", rest: `"opne"` + one},
		"a field under its alias":     {args: []string{"--owner", "{condition: opne}"}, flag: "--owner.state", rest: `"opne"` + one},
		"a list in a list of objects": {args: []string{"--item.states", "open", "--item", "{states: [x]}"}, flag: "--item.states", rest: `"x"` + each},
		"a piped query parameter":     {piped: "status: [open, opne]", flag: "--status", rest: `"opne"` + each},
	} {
		t.Run(name, func(t *testing.T) {
			call := testCall{flags: flags(), kind: ApplicationJSON, args: append([]string{"create"}, test.args...), piped: test.piped}
			written := captureStderr(t, func() { call.send(t) })
			if test.flag == "" {
				assert.Empty(t, written)
				return
			}
			assert.Equal(t, fmt.Sprintf(warning, test.flag)+test.rest, written)
		})
	}
}

// playPipedCommand runs a command that needs --q, with the standard input of this program, and sends its request.
func playPipedCommand() {
	kind, metadata := ApplicationJSON, map[string]any{}
	if os.Getenv("CMDUTIL_TEST_READS") != "" {
		kind, metadata = EmptyBody, map[string]any{onlyReads: true}
	}
	root := &cli.Command{Name: "acme", Commands: []*cli.Command{{
		Name: "run", Metadata: metadata,
		Flags: []cli.Flag{
			&requestflag.Flag[string]{Name: "q", QueryPath: "q", Required: true},
			&requestflag.Flag[string]{Name: "size", QueryPath: "size"},
		},
		Action: func(_ context.Context, cmd *cli.Command) error {
			options, err := flagOptions(cmd, apiquery.NestedQueryFormatBrackets, apiquery.ArrayQueryFormatRepeat, kind, false)
			if err != nil {
				return err
			}
			response, err := option.Send(os.Getenv("CMDUTIL_TEST_URL"), options...)
			if err != nil {
				return err
			}
			return response.Body.Close()
		},
	}}}
	if err := root.Run(context.Background(), append([]string{"acme", "run"}, os.Args[1:]...)); err != nil {
		os.Stderr.WriteString(err.Error())
		os.Exit(1)
	}
	os.Exit(0)
}

// pipedRun is a command that runs in a process of its own.
type pipedRun struct {
	command *exec.Cmd
	stderr  *bufio.Reader
	query   url.Values // what the API received, once the command has ended
}

// startPiped starts a command that only reads, or one that changes something, on an input. It is killed when it is
// not done after 10 seconds. onRequest, if any, runs while the command waits for the API's answer.
func startPiped(t *testing.T, input *os.File, isReading bool, onRequest func(), args ...string) *pipedRun {
	t.Helper()
	run := &pipedRun{}
	server := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, request *http.Request) {
		run.query = request.URL.Query()
		if onRequest != nil {
			onRequest()
		}
	}))
	t.Cleanup(server.Close)
	binary, err := os.Executable()
	require.NoError(t, err)
	run.command = exec.Command(binary, args...)
	run.command.Env = append(os.Environ(), "CMDUTIL_TEST_ROLE=piped command", "CMDUTIL_TEST_URL="+server.URL)
	if isReading {
		run.command.Env = append(run.command.Env, "CMDUTIL_TEST_READS=1")
	}
	run.command.Stdin = input
	stderr, err := run.command.StderrPipe()
	require.NoError(t, err)
	run.stderr = bufio.NewReader(stderr)
	require.NoError(t, run.command.Start())
	timer := time.AfterFunc(10*time.Second, func() { _ = run.command.Process.Kill() })
	t.Cleanup(func() { timer.Stop() })
	return run
}

// finish waits until the command has ended well, and returns what it still wrote to stderr.
func (r *pipedRun) finish(t *testing.T) string {
	t.Helper()
	written, err := io.ReadAll(r.stderr)
	require.NoError(t, err)
	require.NoError(t, r.command.Wait(), string(written))
	return string(written)
}

// openInputPipe returns both ends of a pipe that the test closes.
func openInputPipe(t *testing.T) (*os.File, *os.File) {
	t.Helper()
	reader, writer, err := os.Pipe()
	require.NoError(t, err)
	t.Cleanup(func() { _, _ = reader.Close(), writer.Close() })
	return reader, writer
}

func TestAReadingCommandRunsWithoutASilentPipe(t *testing.T) {
	reader, writer := openInputPipe(t)
	run := startPiped(t, reader, true, func() {
		_, err := writer.WriteString("for the next program")
		assert.NoError(t, err)
		time.Sleep(100 * time.Millisecond)
	}, "--q", "flag")

	assert.Equal(t, "Note: nothing came on standard input, so the command runs without piped data.\n", run.finish(t))
	assert.Equal(t, url.Values{"q": {"flag"}}, run.query)

	require.NoError(t, writer.Close())
	unread, err := io.ReadAll(reader)
	require.NoError(t, err)
	assert.Equal(t, "for the next program", string(unread))
}

func TestACommandThatMayNeedPipedDataWaitsForIt(t *testing.T) {
	for name, test := range map[string]struct {
		isReading bool
		args      []string
		want      url.Values
	}{
		"it changes something":          {false, []string{"--q", "flag"}, url.Values{"q": {"flag"}, "size": {"3"}}},
		"a required parameter is unset": {true, nil, url.Values{"q": {"piped"}, "size": {"3"}}},
	} {
		t.Run(name, func(t *testing.T) {
			reader, writer := openInputPipe(t)
			run := startPiped(t, reader, test.isReading, nil, test.args...)
			line, err := run.stderr.ReadString('\n')
			require.NoError(t, err)
			assert.Contains(t, line, "Waiting for data on standard input.")
			assert.Contains(t, line, "< /dev/null")
			assert.Contains(t, line, "$null |")

			_, err = writer.WriteString(`{q: piped, size: "3"}`)
			require.NoError(t, err)
			require.NoError(t, writer.Close())
			assert.Empty(t, run.finish(t))
			assert.Equal(t, test.want, run.query)
		})
	}
}

func TestReadsSlowPipedDataToItsEnd(t *testing.T) {
	for _, isReading := range []bool{true, false} {
		reader, writer := openInputPipe(t)
		_, err := writer.WriteString(`{q: piped, `)
		require.NoError(t, err)
		run := startPiped(t, reader, isReading, nil, "--q", "flag")
		time.Sleep(2 * pipedDataGrace)
		_, err = writer.WriteString(`size: "3"}`)
		require.NoError(t, err)
		require.NoError(t, writer.Close())

		assert.Empty(t, run.finish(t))
		assert.Equal(t, url.Values{"q": {"flag"}, "size": {"3"}}, run.query)
	}
}

func TestAnInputThatEndsAtOnceIsNoPipedData(t *testing.T) {
	reader, writer := openInputPipe(t)
	require.NoError(t, writer.Close())
	file, err := os.Open(writeFile(t, "empty", ""))
	require.NoError(t, err)
	defer file.Close()
	for _, input := range []*os.File{reader, file} {
		run := startPiped(t, input, false, nil, "--q", "flag")
		assert.Empty(t, run.finish(t))
		assert.Equal(t, url.Values{"q": {"flag"}}, run.query)
	}
}
