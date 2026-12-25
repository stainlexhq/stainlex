// Stands in for the fixed runtime of M10 tasks 798 and 799 in the tests of tasks 806 to 814: the smallest
// code with the names and the signatures the generated commands call. The real files replace it.

package cmd

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"iter"
	"maps"
	"mime/multipart"
	"net/http"
	"os"

	"example.invalid/acme-cli/internal/apiform"
	"example.invalid/acme-cli/internal/apiquery"
	"example.invalid/acme-cli/internal/requestflag"
	"example.invalid/acme-go/option"
	"github.com/goccy/go-yaml"
	"github.com/tidwall/gjson"
	"github.com/urfave/cli/v3"
)

// OutputFormats are the formats --format takes.
var OutputFormats = []string{"auto", "explore", "json", "jsonl", "pretty", "raw", "yaml"}

// ValidateBaseURL accepts any URL.
func ValidateBaseURL(string, string) error { return nil }

// DisplayOptions say how to print a value.
type DisplayOptions struct {
	Format           string
	IsFormatExplicit bool
	Output           io.Writer
	RawOutput        bool
	Transform        string
}

// BodyContentType says how flagOptions sends the body flags.
type BodyContentType int

// The body kinds.
const (
	EmptyBody BodyContentType = iota
	ApplicationJSON
	MultipartFormEncoded
	FormURLEncoded
	ApplicationOctetStream
)

func getDefaultRequestOptions(cmd *cli.Command) []option.RequestOption {
	return []option.RequestOption{
		option.WithBaseURL(cmd.Root().String("base-url")),
		option.WithAPIKey(cmd.Root().String("api-key")),
	}
}

func flagOptions(cmd *cli.Command, nested apiquery.NestedQueryFormat, array apiquery.ArrayQueryFormat, kind BodyContentType, _ bool) ([]option.RequestOption, error) {
	piped, err := readPipedData(cmd)
	if err != nil {
		return nil, err
	}
	if missing := requestflag.GetMissingRequiredFlags(cmd, piped); len(missing) > 0 {
		return nil, fmt.Errorf("required flag --%s not set", missing[0].Names()[0])
	}
	contents := requestflag.ExtractRequestContents(cmd)
	if fields, ok := contents.Body.(map[string]any); ok && piped != nil {
		contents.Body = piped
		if merged, ok := piped.(map[string]any); ok {
			maps.Copy(merged, fields)
		}
	}
	query, err := apiquery.MarshalWithSettings(contents.Queries, apiquery.QuerySettings{NestedFormat: nested, ArrayFormat: array})
	if err != nil {
		return nil, err
	}
	var options []option.RequestOption
	for name, values := range query {
		for _, value := range values {
			options = append(options, option.WithQueryAdd(name, value))
		}
	}
	for name, value := range contents.Headers {
		options = append(options, option.WithHeader(name, fmt.Sprint(value)))
	}
	switch kind {
	case ApplicationJSON:
		body, err := json.Marshal(contents.Body)
		if err != nil {
			return nil, err
		}
		return append(options, option.WithRequestBody("application/json", body)), nil
	case ApplicationOctetStream:
		body, err := os.ReadFile(contents.Body.(string))
		if err != nil {
			return nil, err
		}
		return append(options, option.WithRequestBody("application/octet-stream", body)), nil
	case MultipartFormEncoded:
		return appendMultipart(cmd, options, contents.Body.(map[string]any))
	}
	return options, nil
}

func readPipedData(cmd *cli.Command) (any, error) {
	input, err := io.ReadAll(os.Stdin)
	if err != nil || len(input) == 0 {
		return nil, err
	}
	var piped any
	if err := yaml.Unmarshal(input, &piped); err != nil {
		return nil, err
	}
	if fields, ok := piped.(map[string]any); ok {
		return piped, requestflag.ApplyStdinDataToFlags(cmd, fields)
	}
	return piped, nil
}

func appendMultipart(cmd *cli.Command, options []option.RequestOption, fields map[string]any) ([]option.RequestOption, error) {
	for _, flag := range cmd.Flags {
		target, ok := flag.(requestflag.InRequest)
		if !ok || !target.IsFileInput() || !flag.IsSet() {
			continue
		}
		file, err := os.Open(flag.Get().(string))
		if err != nil {
			return nil, err
		}
		defer file.Close()
		fields[target.GetBodyPath()] = file
	}
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	if err := errors.Join(apiform.Marshal(fields, writer), writer.Close()); err != nil {
		return nil, err
	}
	return append(options, option.WithRequestBody(writer.FormDataContentType(), body.Bytes())), nil
}

// ShowJSON prints the format, whether it was explicit, the transform and the value.
func ShowJSON(value gjson.Result, options DisplayOptions) error {
	if options.Transform != "" {
		value = value.Get(options.Transform)
	}
	_, err := fmt.Fprintf(options.Output, "%s %t %s\n", options.Format, options.IsFormatExplicit, value.Raw)
	return err
}

// ShowJSONIterator prints items one by one, at most maxItems of them when it is not zero.
func ShowJSONIterator(items iter.Seq2[gjson.Result, error], maxItems int64, options DisplayOptions) error {
	var count int64
	for item, err := range items {
		if err != nil {
			return err
		}
		if err := ShowJSON(item, options); err != nil {
			return err
		}
		if count++; count == maxItems {
			break
		}
	}
	return nil
}

// ShowJSONStream prints each event as it comes.
func ShowJSONStream(events iter.Seq2[gjson.Result, error], options DisplayOptions) error {
	return ShowJSONIterator(events, 0, options)
}

func writeBinaryResponse(response *http.Response, stdout io.Writer, path string) error {
	if path == "" {
		_, err := io.Copy(stdout, response.Body)
		return err
	}
	file, err := os.Create(path)
	if err != nil {
		return err
	}
	defer file.Close()
	_, err = io.Copy(file, response.Body)
	return err
}
