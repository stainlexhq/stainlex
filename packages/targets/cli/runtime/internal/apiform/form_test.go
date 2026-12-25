package apiform

import (
	"bytes"
	"io"
	"mime"
	"mime/multipart"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// formPart is one part read back from an encoded body.
type formPart struct {
	name, filename, contentType, content string
}

// encodeForm encodes a value and reads its parts back in order.
func encodeForm(t *testing.T, value any, format FormFormat) []formPart {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	require.NoError(t, MarshalWithSettings(value, writer, format))
	require.NoError(t, writer.Close())

	_, params, err := mime.ParseMediaType(writer.FormDataContentType())
	require.NoError(t, err)
	reader := multipart.NewReader(&body, params["boundary"])
	var parts []formPart
	for {
		part, err := reader.NextPart()
		if err == io.EOF {
			return parts
		}
		require.NoError(t, err)
		content, err := io.ReadAll(part)
		require.NoError(t, err)
		parts = append(parts, formPart{part.FormName(), part.FileName(), part.Header.Get("Content-Type"), string(content)})
	}
}

// fieldsOf returns the name=content of each part.
func fieldsOf(parts []formPart) []string {
	var fields []string
	for _, part := range parts {
		fields = append(fields, part.name+"="+part.content)
	}
	return fields
}

func TestScalarFieldsInNameOrder(t *testing.T) {
	var nilPointer *string
	parts := encodeForm(t, map[string]any{
		"text": "hi", "count": int64(3), "ratio": 0.5, "on": true, "none": nil, "unset": nilPointer,
	}, FormatRepeat)
	assert.Equal(t, []string{"count=3", "none=", "on=true", "ratio=0.5", "text=hi", "unset="}, fieldsOf(parts))
}

func TestNestedObjectsUseDots(t *testing.T) {
	parts := encodeForm(t, map[string]any{"meta": map[string]any{"b": "2", "a": "1"}}, FormatRepeat)
	assert.Equal(t, []string{"meta.a=1", "meta.b=2"}, fieldsOf(parts))
}

func TestArrayFormats(t *testing.T) {
	list := map[string]any{"tags": []any{"x", 2, nil}}
	for _, tc := range []struct {
		format FormFormat
		want   []string
	}{
		{FormatRepeat, []string{"tags=x", "tags=2", "tags="}},
		{FormatComma, []string{"tags=x,2,"}},
		{FormatBrackets, []string{"tags[]=x", "tags[]=2", "tags[]="}},
		{FormatIndicesDots, []string{"tags.0=x", "tags.1=2", "tags.2="}},
		{FormatIndicesBrackets, []string{"tags[0]=x", "tags[1]=2", "tags[2]="}},
	} {
		assert.Equal(t, tc.want, fieldsOf(encodeForm(t, list, tc.format)), tc.format)
	}
}

func TestCommaFormatRejectsObjects(t *testing.T) {
	writer := multipart.NewWriter(io.Discard)
	err := MarshalWithSettings(map[string]any{"rows": []any{map[string]any{"a": 1}}}, writer, FormatComma)
	assert.Error(t, err)
}

// namedReader is a reader that names its file and content type.
type namedReader struct {
	io.Reader
	filename, contentType string
}

func (r namedReader) Filename() string    { return r.filename }
func (r namedReader) ContentType() string { return r.contentType }

func TestReadersBecomeFileParts(t *testing.T) {
	parts := encodeForm(t, map[string]any{
		"anonymous": strings.NewReader("raw"),
		"named":     namedReader{strings.NewReader("{}"), `a "b".json`, "application/json"},
		"purpose":   "upload",
	}, FormatRepeat)

	require.Len(t, parts, 3)
	assert.Equal(t, formPart{"anonymous", "anonymous_file", "application/octet-stream", "raw"}, parts[0])
	assert.Equal(t, formPart{"named", `a "b".json`, "application/json", "{}"}, parts[1])
	assert.Equal(t, formPart{"purpose", "", "", "upload"}, parts[2])
}

func TestMarshalRepeatsListFields(t *testing.T) {
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	require.NoError(t, Marshal(map[string]any{"ids": []string{"a", "b"}}, writer))
	require.NoError(t, writer.Close())
	assert.Equal(t, 2, strings.Count(body.String(), `name="ids"`))
}

func TestUnsupportedValuesAreErrors(t *testing.T) {
	writer := multipart.NewWriter(io.Discard)
	assert.Error(t, Marshal(map[int]any{1: "x"}, writer))
	assert.Error(t, Marshal(map[string]any{"f": func() {}}, writer))
	assert.NoError(t, Marshal(nil, writer))
}

// encodeRaw encodes a value and returns the raw body.
func encodeRaw(t *testing.T, value any) string {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	require.NoError(t, Marshal(value, writer))
	require.NoError(t, writer.Close())
	return body.String()
}

func TestAnUploadedFileSendsItsNameWithoutItsFolder(t *testing.T) {
	folder := filepath.Join(t.TempDir(), "private-folder")
	require.NoError(t, os.Mkdir(folder, 0o700))
	path := filepath.Join(folder, "photo.png")
	require.NoError(t, os.WriteFile(path, []byte("pixels"), 0o600))
	file, err := os.Open(path)
	require.NoError(t, err)
	defer file.Close()

	// The raw header is read, because the multipart reader itself drops a folder from a file name.
	raw := encodeRaw(t, map[string]any{"image": file})
	assert.Contains(t, raw, `filename="photo.png"`)
	assert.NotContains(t, raw, "private-folder")
	assert.Contains(t, raw, "pixels")
}

func TestFileFieldNamesAreEscaped(t *testing.T) {
	raw := encodeRaw(t, map[string]any{"a \"b\"\r\nX-Injected: 1": strings.NewReader("x")})
	assert.Contains(t, raw, `name="a \"b\"%0D%0AX-Injected: 1"`)

	raw = encodeRaw(t, map[string]any{"f": namedReader{strings.NewReader("x"), "a\r\nX-Injected: 1", "text/plain"}})
	assert.Contains(t, raw, `filename="a%0D%0AX-Injected: 1"`)
}

func TestNilReadersAreEmptyFields(t *testing.T) {
	var file *os.File
	for _, value := range []any{map[string]io.Reader{"f": nil}, map[string]any{"f": file}} {
		assert.Equal(t, []formPart{{"f", "", "", ""}}, encodeForm(t, value, FormatRepeat))
	}
}

func TestCommaFormatKeepsAFloat32Short(t *testing.T) {
	parts := encodeForm(t, map[string]any{"n": []float32{0.1, 2}}, FormatComma)
	assert.Equal(t, []string{"n=0.1,2"}, fieldsOf(parts))
}

func TestATypedNilReaderInAnInterfaceIsAnEmptyField(t *testing.T) {
	var file *os.File
	assert.Equal(t, []formPart{{"f", "", "", ""}}, encodeForm(t, map[string]io.Reader{"f": file}, FormatRepeat))
}

func TestAContentTypeCannotAddAHeaderLine(t *testing.T) {
	raw := encodeRaw(t, map[string]any{"f": namedReader{strings.NewReader("x"), "a", "text/plain\r\nX-Injected: 1"}})
	assert.NotContains(t, raw, "\r\nX-Injected")
}

// brokenReader fails after its first bytes.
type brokenReader struct{}

func (brokenReader) Read(buffer []byte) (int, error) { return copy(buffer, "part"), assert.AnError }

func TestAReadErrorIsReturned(t *testing.T) {
	writer := multipart.NewWriter(io.Discard)
	assert.ErrorIs(t, Marshal(map[string]any{"f": brokenReader{}}, writer), assert.AnError)
}

func TestCommaFormatReadsPointersAndNamesTheField(t *testing.T) {
	text := "x"
	parts := encodeForm(t, map[string]any{"n": []*string{&text, nil}}, FormatComma)
	assert.Equal(t, []string{"n=x,"}, fieldsOf(parts))

	writer := multipart.NewWriter(io.Discard)
	err := MarshalWithSettings(map[string]any{"rows": []any{[]any{1}}}, writer, FormatComma)
	assert.ErrorContains(t, err, `"rows"`)
}
