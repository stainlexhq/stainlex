package cmd

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"mime/multipart"
	"os"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"stainlex.invalid/cli/internal/apiform"
	"stainlex.invalid/cli/internal/apiquery"
	"stainlex.invalid/cli/internal/binaryparam"
	"stainlex.invalid/cli/internal/debugmiddleware"
	"stainlex.invalid/cli/internal/requestflag"
	"stainlex.invalid/runtime/option"

	"github.com/urfave/cli/v3"
)

// BodyContentType says how a command sends its request body.
type BodyContentType int

const (
	// EmptyBody sends no body.
	EmptyBody BodyContentType = iota
	// ApplicationJSON sends the body as JSON.
	ApplicationJSON
	// FormURLEncoded sends the body's fields as an HTML form does.
	FormURLEncoded
	// MultipartFormEncoded sends each field as a part, and streams files.
	MultipartFormEncoded
	// ApplicationOctetStream streams one file as the whole body.
	ApplicationOctetStream
)

// multipartArrayFormat is how a multipart body writes a list.
const multipartArrayFormat = apiform.FormatRepeat

// pipedDataGrace is how long a command waits for the first byte of piped data, or for its end, before it acts on the
// silence. Data that has begun is read to its end, however slowly it comes.
const pipedDataGrace = time.Second

// onlyReads is the key in a command's Metadata that is true when its request changes nothing: a GET or a HEAD.
const onlyReads = "onlyReads"

// The keys in a command's Metadata that say what the API does with body fields the command has no flag for.
// Without either, a piped field like that is sent, and a note on stderr names it.
const (
	// allowsExtraFields is true when the API says it takes them.
	allowsExtraFields = "allowsExtraFields"
	// refusesExtraFields is true when the API says it does not.
	refusesExtraFields = "refusesExtraFields"
)

// bodyMediaType is the key in a command's Metadata that holds the media type of a JSON body, when the API
// names another than application/json.
const bodyMediaType = "bodyMediaType"

// flagOptions turns a command's flags, and the YAML or JSON piped to it, into the options of its API
// request. Flags win over piped data. Only a value typed on the command line can name a file to read.
//
// It returns an error, and sends nothing, when a required flag is missing or the piped data does not fit
// the command. ignoreStdin leaves standard input unread.
func flagOptions(
	cmd *cli.Command,
	nestedFormat apiquery.NestedQueryFormat,
	arrayFormat apiquery.ArrayQueryFormat,
	bodyKind BodyContentType,
	ignoreStdin bool,
) ([]option.RequestOption, error) {
	var piped any
	if !ignoreStdin && !takesStdinAsFile(cmd) {
		var err error
		if piped, err = readPipedData(cmd); err != nil {
			return nil, err
		}
	}
	pipedBody, err := applyPipedData(cmd, piped, bodyKind)
	if err != nil {
		return nil, err
	}
	if err := checkRequiredFlags(cmd, pipedBody); err != nil {
		return nil, err
	}

	values := &valueReader{
		stdin:   cmd.Root().Reader,
		streams: bodyKind == MultipartFormEncoded || bodyKind == ApplicationOctetStream,
	}
	settings := apiquery.QuerySettings{NestedFormat: nestedFormat, ArrayFormat: arrayFormat}
	options, err := values.buildOptions(cmd, pipedBody, bodyKind, settings)
	if err != nil {
		values.close()
		return nil, err
	}
	for _, sentence := range requestflag.DescribeUndocumentedValues(cmd) {
		fmt.Fprintln(os.Stderr, "Warning: "+sentence)
	}
	if cmd.Root().Bool("debug") {
		logger := debugmiddleware.NewRequestLogger(credentials)
		options = append(options, option.WithMiddleware(logger.Middleware()))
	}
	return options, nil
}

// checkRequiredFlags returns an error naming the required flags that nothing supplied.
func checkRequiredFlags(cmd *cli.Command, pipedBody any) error {
	missing := requestflag.GetMissingRequiredFlags(cmd, pipedBody)
	if len(missing) == 0 {
		return nil
	}
	names := make([]string, len(missing))
	for index, flag := range missing {
		names[index] = strconv.Quote(flag.Names()[0])
	}
	noun := "flag"
	if len(names) > 1 {
		noun = "flags"
	}
	return fmt.Errorf("Required %s %s not set\nRun '%s --help' for usage",
		noun, strings.Join(names, ", "), cmd.FullName())
}

// isInputPiped tells whether standard input is a pipe or a file, not a terminal.
func isInputPiped(input io.Reader) bool {
	file, isFile := input.(*os.File)
	if !isFile {
		return input != nil
	}
	info, err := file.Stat()
	return err == nil && info.Mode()&(os.ModeCharDevice|os.ModeDir) == 0
}

// awaitPipedData waits until standard input has a byte to read or has ended, and tells whether to read it. A program
// may be started with a pipe that nobody uses. After pipedDataGrace a command that only reads, and has its required
// parameters, runs without piped data. Any other says that it waits and goes on waiting, because without the data it
// could send an incomplete change.
func awaitPipedData(cmd *cli.Command) bool {
	file, isFile := cmd.Root().Reader.(*os.File)
	if !isFile || hasInput(file, pipedDataGrace) {
		return true
	}
	if cmd.Metadata[onlyReads] == true && len(requestflag.GetMissingRequiredFlags(cmd, nil)) == 0 {
		fmt.Fprintln(os.Stderr, "Note: nothing came on standard input, so the command runs without piped data.")
		return false
	}
	fmt.Fprintln(os.Stderr, "Waiting for data on standard input. To run without it, give an empty input: "+
		"put < /dev/null after the command or, in PowerShell, $null | before it.")
	return true
}

// readPipedData parses what is piped to a command as YAML, which JSON is a part of. It returns nil when
// nothing is piped.
func readPipedData(cmd *cli.Command) (any, error) {
	input := cmd.Root().Reader
	if !isInputPiped(input) || !awaitPipedData(cmd) {
		return nil, nil
	}
	content, err := io.ReadAll(input)
	if err != nil {
		return nil, fmt.Errorf("cannot read the piped data: %w", err)
	}
	if !utf8.Valid(content) {
		return nil, errors.New("the piped data is not text; to send a file, name it with the command's file flag")
	}
	// Some Windows programs start their output with a byte order mark.
	var data any
	err = requestflag.DecodeYAML(bytes.TrimPrefix(content, []byte("\ufeff")), &data)
	if errors.Is(err, requestflag.ErrManyDocuments) {
		return nil, errors.New("the piped data holds more than one document; run the command once for each")
	}
	if err != nil {
		return nil, fmt.Errorf("the piped data is not valid YAML or JSON: %w", err)
	}
	return data, nil
}

// applyPipedData sets the path, query and header flags from piped data, and returns what is left for the
// body: an object, or for a command whose body is one value, that value.
func applyPipedData(cmd *cli.Command, piped any, bodyKind BodyContentType) (any, error) {
	if piped == nil {
		return nil, nil
	}
	takesFields := bodyKind == ApplicationJSON || bodyKind == FormURLEncoded || bodyKind == MultipartFormEncoded
	bodyFlags := listBodyFlags(cmd)
	takesWholeBody := takesFields && slices.ContainsFunc(bodyFlags, isBodyRoot)

	data, isObject := piped.(map[string]any)
	if !isObject {
		if !takesWholeBody {
			return nil, errors.New("the piped data must be an object whose keys are parameters of this command; " +
				"to run the command without piped data, redirect its input from an empty file")
		}
		if slices.ContainsFunc(bodyFlags, requestflag.IsGiven) {
			return nil, errors.New("body flags cannot be combined with piped data that is not an object: " +
				"give the body one way or the other")
		}
		return piped, nil
	}

	fields, err := sortPipedFields(cmd, data)
	if err != nil {
		return nil, err
	}
	if len(fields.unknown) > 0 {
		names := strings.Join(fields.unknown, ", ")
		if !takesFields || cmd.Metadata[refusesExtraFields] == true {
			return nil, fmt.Errorf("the piped data has a key that is not a parameter of this command: %s (it takes: %s)",
				names, strings.Join(fields.parameters, ", "))
		}
		if !takesWholeBody && cmd.Metadata[allowsExtraFields] != true {
			fmt.Fprintf(os.Stderr, "Note: the piped data has a key this command does not know, sent as it is: %s\n", names)
		}
	}
	if err := requestflag.ApplyStdinDataToFlags(cmd, fields.forFlags); err != nil {
		return nil, err
	}
	if takesWholeBody && len(data) > 0 && len(fields.forBody) == 0 {
		// Every key was for the path, the query or a header, so no body was piped.
		return nil, nil
	}
	return fields.forBody, nil
}

// listBodyFlags returns the command's flags that are sent in the body.
func listBodyFlags(cmd *cli.Command) []cli.Flag {
	var flags []cli.Flag
	for _, flag := range cmd.Flags {
		if target, ok := flag.(requestflag.InRequest); ok && (target.IsBodyRoot() || target.GetBodyPath() != "") {
			flags = append(flags, flag)
		}
	}
	return flags
}

// isBodyRoot tells whether a flag's value is the whole body.
func isBodyRoot(flag cli.Flag) bool {
	target, ok := flag.(requestflag.InRequest)
	return ok && target.IsBodyRoot()
}

// pipedFields are the fields of a piped object, under the API's own names.
type pipedFields struct {
	forFlags   map[string]any // what sets path, query and header flags, and the inner flags of an object
	forBody    map[string]any // what is sent in the body
	unknown    []string       // the keys no parameter takes, quoted; their values are in forBody
	parameters []string       // the names of the command's parameters
}

// sortPipedFields sorts a piped object's fields by where they are sent.
func sortPipedFields(cmd *cli.Command, data map[string]any) (pipedFields, error) {
	fields := pipedFields{forFlags: maps.Clone(data), forBody: map[string]any{}}
	outsideBody := map[string]bool{}
	known := map[string]bool{}
	rootFields := map[string]bool{}
	var root cli.Flag
	for _, flag := range cmd.Flags {
		if inner, ok := flag.(requestflag.HasOuterFlag); ok && isBodyRoot(inner.GetOuterFlag()) {
			fields.parameters = append(fields.parameters, inner.GetInnerField())
			for _, key := range append([]string{inner.GetInnerField()}, inner.GetDataAliases()...) {
				rootFields[key] = true
			}
		}
		target, ok := flag.(requestflag.InRequest)
		if !ok {
			continue
		}
		if target.IsBodyRoot() {
			root = flag
		}
		place := firstNonEmpty(target.GetPathParam(), target.GetQueryPath(), target.GetHeaderPath())
		outsideBody[place] = true
		name := firstNonEmpty(place, target.GetBodyPath())
		if name == "" {
			continue
		}
		fields.parameters = append(fields.parameters, name)
		key, err := findPipedKey(flag, data, append([]string{name}, target.GetDataAliases()...))
		if err != nil {
			return fields, err
		}
		if key == "" {
			continue
		}
		known[key] = true
		if place != "" {
			continue
		}
		value, err := preparePipedField(cmd, flag, key, data[key])
		if err != nil {
			return fields, err
		}
		fields.forBody[name] = value
	}

	for _, key := range slices.Sorted(maps.Keys(data)) {
		if known[key] {
			continue
		}
		if !rootFields[key] {
			fields.unknown = append(fields.unknown, strconv.Quote(key))
		}
		fields.forBody[key] = data[key]
	}
	if root != nil {
		body, err := renameInnerFields(cmd, root, fields.forBody)
		if err != nil {
			return fields, err
		}
		fields.forBody = body.(map[string]any)
	}
	for name, value := range fields.forBody {
		// A body field and a path parameter may share a name; then the field must not set the path.
		if !outsideBody[name] {
			fields.forFlags[name] = value
		}
	}
	return fields, nil
}

// firstNonEmpty returns the first text that is not empty.
func firstNonEmpty(texts ...string) string {
	for _, text := range texts {
		if text != "" {
			return text
		}
	}
	return ""
}

// findPipedKey returns which of a parameter's keys an object has, or "" for none. Two of them are an
// error, because one value would be lost.
func findPipedKey(flag cli.Flag, object map[string]any, keys []string) (string, error) {
	found := ""
	for _, key := range keys {
		if _, ok := object[key]; !ok || key == found {
			continue
		}
		if found != "" {
			return "", fmt.Errorf("the keys %q and %q both set --%s: keep one", found, key, flag.Names()[0])
		}
		found = key
	}
	return found, nil
}

// preparePipedField returns a piped body field as the API takes it: the fields of its objects under their
// own names, and one value for a list as a list.
func preparePipedField(cmd *cli.Command, flag cli.Flag, key string, value any) (any, error) {
	if value == nil {
		return nil, nil
	}
	if flag.(requestflag.InRequest).IsFileInput() && !flag.IsSet() {
		return nil, fmt.Errorf("--%s names a file to send, so it must be given on the command line: "+
			"the piped key %q cannot set it", flag.Names()[0], key)
	}
	value, err := renameFieldsOf(cmd, flag, value)
	if err != nil {
		return nil, fmt.Errorf("the piped key %q: %w", key, err)
	}
	if _, isList := value.([]any); isList {
		return value, nil
	}
	if holds := reflect.TypeOf(flag.Get()); holds != nil && holds.Kind() == reflect.Slice {
		return []any{value}, nil
	}
	return value, nil
}

// renameFieldsOf returns a flag's value with the data aliases in its object, or in each object of its list,
// replaced as renameInnerFields does.
func renameFieldsOf(cmd *cli.Command, flag cli.Flag, value any) (any, error) {
	list, isList := value.([]any)
	if !isList {
		return renameInnerFields(cmd, flag, value)
	}
	renamed := make([]any, len(list))
	for index, element := range list {
		var err error
		if renamed[index], err = renameInnerFields(cmd, flag, element); err != nil {
			return nil, fmt.Errorf("element %d: %w", index+1, err)
		}
	}
	return renamed, nil
}

// renameInnerFields returns a copy of an object with each data alias of its inner flags replaced by
// the field's own name. Anything but an object is returned as it is.
func renameInnerFields(cmd *cli.Command, outer cli.Flag, value any) (any, error) {
	object, isObject := value.(map[string]any)
	if !isObject {
		return value, nil
	}
	renamed := maps.Clone(object)
	for _, flag := range cmd.Flags {
		inner, ok := flag.(requestflag.HasOuterFlag)
		if !ok || inner.GetOuterFlag() != outer {
			continue
		}
		field := inner.GetInnerField()
		key, err := findPipedKey(flag, object, append([]string{field}, inner.GetDataAliases()...))
		if err != nil {
			return nil, err
		}
		if key != "" && key != field {
			delete(renamed, key)
			renamed[field] = object[key]
		}
	}
	return renamed, nil
}

// buildOptions reads each set flag's value and turns the query, the headers and the body into options.
func (r *valueReader) buildOptions(
	cmd *cli.Command, pipedBody any, bodyKind BodyContentType, settings apiquery.QuerySettings,
) ([]option.RequestOption, error) {
	var options []option.RequestOption
	queries := map[string]any{}
	for _, flag := range cmd.Flags {
		target, ok := flag.(requestflag.InRequest)
		if !ok || !flag.IsSet() || target.GetQueryPath() == "" && target.GetHeaderPath() == "" {
			continue
		}
		value, err := r.readText(flag)
		if err != nil {
			return nil, err
		}
		if path := target.GetQueryPath(); path != "" {
			// The SDK sends a required parameter empty when its params hold no value, as they do here.
			options = append(options, option.WithQueryDel(path))
			queries[path] = value
		}
		if path := target.GetHeaderPath(); path != "" && value != nil {
			text, err := formatHeader(value)
			if err != nil {
				return nil, fmt.Errorf("--%s: %w", flag.Names()[0], err)
			}
			options = append(options, option.WithHeader(path, text))
		}
	}

	encoded, err := apiquery.MarshalWithSettings(queries, settings)
	if err != nil {
		return nil, err
	}
	for _, key := range slices.Sorted(maps.Keys(encoded)) {
		options = append(options, option.WithQueryDel(key))
		for _, value := range encoded[key] {
			options = append(options, option.WithQueryAdd(key, value))
		}
	}

	if bodyKind == EmptyBody {
		return options, nil
	}
	body, hasBody, err := r.mergeBody(cmd, pipedBody)
	if err != nil || !hasBody {
		return options, err
	}
	bodyOption, err := r.buildBodyOption(cmd, body, bodyKind, settings)
	if err != nil {
		return nil, err
	}
	return append(options, bodyOption), nil
}

// formatHeader writes a header value: a list joined by commas, and an object as JSON. The line end that
// closes most text files is left out, since a header cannot hold one.
func formatHeader(value any) (string, error) {
	if _, isObject := value.(map[string]any); isObject {
		encoded, err := json.Marshal(value)
		return string(encoded), err
	}
	encoded, err := apiquery.Marshal(map[string]any{"value": value})
	return strings.TrimRight(encoded.Get("value"), "\r\n"), err
}

// mergeBody sets the body flags' values on the piped body. A flag's value wins; two objects are merged
// field by field. It returns false when there is nothing to send.
func (r *valueReader) mergeBody(cmd *cli.Command, pipedBody any) (any, bool, error) {
	fields, isObject := pipedBody.(map[string]any)
	if pipedBody != nil && !isObject {
		return pipedBody, true, nil
	}
	fields = maps.Clone(fields)
	if fields == nil {
		fields = map[string]any{}
	}
	var whole any
	hasWhole := false
	for _, flag := range listBodyFlags(cmd) {
		if !flag.IsSet() {
			continue
		}
		path := flag.(requestflag.InRequest).GetBodyPath()
		if _, isPiped := fields[path]; isPiped && !requestflag.IsGiven(flag) {
			continue
		}
		value, err := r.read(flag)
		if err != nil {
			return nil, false, err
		}
		if value, err = renameFieldsOf(cmd, flag, value); err != nil {
			return nil, false, fmt.Errorf("--%s: %w", flag.Names()[0], err)
		}
		if isBodyRoot(flag) {
			whole, hasWhole = value, true
		} else {
			fields[path] = mergeFields(fields[path], value)
		}
	}
	if !hasWhole {
		// An empty object is a body where the body is one value: a map with nothing in it.
		isEmptyBody := isObject && slices.ContainsFunc(listBodyFlags(cmd), isBodyRoot)
		return fields, len(fields) > 0 || isEmptyBody, nil
	}
	if len(fields) == 0 {
		return whole, true, nil
	}
	if _, isObject := whole.(map[string]any); !isObject {
		return nil, false, errors.New("a body that is not an object cannot be combined with other fields: " +
			"give the body one way or the other")
	}
	return mergeFields(fields, whole), true, nil
}

// mergeFields returns a flag's value over a piped one: field by field when both are objects, else the
// flag's alone.
func mergeFields(piped any, flagValue any) any {
	pipedObject, isPipedObject := piped.(map[string]any)
	flagObject, isFlagObject := flagValue.(map[string]any)
	if !isPipedObject || !isFlagObject {
		return flagValue
	}
	merged := maps.Clone(pipedObject)
	for name, value := range flagObject {
		merged[name] = mergeFields(pipedObject[name], value)
	}
	return merged
}

// buildBodyOption encodes the body. A body without files is kept in memory, so the SDK can send it again
// when it retries; a file is streamed.
func (r *valueReader) buildBodyOption(
	cmd *cli.Command, body any, bodyKind BodyContentType, settings apiquery.QuerySettings,
) (option.RequestOption, error) {
	switch bodyKind {
	case ApplicationOctetStream:
		if text, isText := body.(string); isText {
			body = []byte(text)
		}
		return option.WithRequestBody("application/octet-stream", body), nil
	case FormURLEncoded:
		if _, isObject := body.(map[string]any); !isObject {
			return nil, errors.New("the body of this command must be an object")
		}
		form, err := apiquery.MarshalWithSettings(body, settings)
		if err != nil {
			return nil, err
		}
		return option.WithRequestBody("application/x-www-form-urlencoded", []byte(form.Encode())), nil
	case MultipartFormEncoded:
		return r.buildMultipartOption(body)
	}
	var encoded bytes.Buffer
	encoder := json.NewEncoder(&encoded)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(body); err != nil {
		return nil, fmt.Errorf("the body cannot be written as JSON: %w", err)
	}
	mediaType, isNamed := cmd.Metadata[bodyMediaType].(string)
	if !isNamed {
		mediaType = "application/json"
	}
	return option.WithRequestBody(mediaType, bytes.TrimRight(encoded.Bytes(), "\n")), nil
}

// buildMultipartOption encodes a multipart body, streaming it when it has files.
func (r *valueReader) buildMultipartOption(body any) (option.RequestOption, error) {
	if _, isObject := body.(map[string]any); !isObject {
		return nil, errors.New("the body of this command must be an object")
	}
	if len(r.files) > 0 {
		reader, writer := io.Pipe()
		stream := &multipartStream{
			PipeReader: reader, writer: writer, form: multipart.NewWriter(writer), body: body, files: r.files,
		}
		return option.WithRequestBody(stream.form.FormDataContentType(), stream), nil
	}
	var encoded bytes.Buffer
	form := multipart.NewWriter(&encoded)
	if err := writeMultipart(form, body); err != nil {
		return nil, err
	}
	return option.WithRequestBody(form.FormDataContentType(), encoded.Bytes()), nil
}

// writeMultipart writes a whole multipart body.
func writeMultipart(form *multipart.Writer, body any) error {
	if err := apiform.MarshalWithSettings(body, form, multipartArrayFormat); err != nil {
		return err
	}
	return form.Close()
}

// multipartStream is a multipart body that is written while it is read, so that no file is held in memory.
type multipartStream struct {
	*io.PipeReader
	writer *io.PipeWriter
	form   *multipart.Writer
	body   any
	files  []io.Closer
	start  sync.Once
}

// Read reads the next bytes. The first call starts writing the body.
func (s *multipartStream) Read(buffer []byte) (int, error) {
	s.start.Do(func() {
		go func() { s.writer.CloseWithError(writeMultipart(s.form, s.body)) }()
	})
	return s.PipeReader.Read(buffer)
}

// Close stops the writing and closes the files.
func (s *multipartStream) Close() error {
	err := s.PipeReader.Close()
	for _, file := range s.files {
		err = errors.Join(err, file.Close())
	}
	return err
}

// valueReader reads flag values, and the files that values typed on the command line name.
type valueReader struct {
	stdin       io.Reader
	isStdinUsed bool
	streams     bool        // whether the body takes an open file, rather than its content
	files       []io.Closer // the files opened for the body
}

// close closes the open files, when the request is not sent.
func (r *valueReader) close() {
	for _, file := range r.files {
		_ = file.Close()
	}
}

// originOf returns where a part of a flag's value came from.
func originOf(flag cli.Flag, path ...string) requestflag.Origin {
	if known, ok := flag.(requestflag.HasOrigin); ok {
		return known.OriginOf(path...)
	}
	return requestflag.OriginUnknown
}

// takesStdinAsFile tells whether a file parameter typed on the command line is `-`, so that standard input
// is a file to send and not data.
func takesStdinAsFile(cmd *cli.Command) bool {
	return slices.ContainsFunc(cmd.Flags, func(flag cli.Flag) bool {
		target, ok := flag.(requestflag.InRequest)
		if !ok || !target.IsFileInput() || !flag.IsSet() {
			return false
		}
		paths, _ := listFilePaths(flag.Get())
		return slices.ContainsFunc(paths, binaryparam.IsStdin)
	})
}

// listFilePaths returns the paths a file parameter holds, and whether it holds a list of them.
func listFilePaths(value any) ([]string, bool) {
	switch paths := value.(type) {
	case string:
		return []string{paths}, false
	case *string:
		if paths != nil {
			return []string{*paths}, false
		}
	case []string:
		return paths, true
	}
	return nil, false
}

// readText returns a flag's value with the content of the files it names, never an open file.
func (r *valueReader) readText(flag cli.Flag) (any, error) {
	streams := r.streams
	r.streams = false
	defer func() { r.streams = streams }()
	return r.read(flag)
}

// read returns a flag's value, with the files it names read or opened.
func (r *valueReader) read(flag cli.Flag) (any, error) {
	var value any
	var err error
	if flag.(requestflag.InRequest).IsFileInput() {
		value, err = r.readFileParameter(flag)
	} else {
		value, err = r.readPart(flag, flag.Get(), nil)
	}
	if err != nil {
		return nil, fmt.Errorf("--%s: %w", flag.Names()[0], err)
	}
	return value, nil
}

// readFileParameter reads or opens the files of a parameter whose value is always a path.
func (r *valueReader) readFileParameter(flag cli.Flag) (any, error) {
	paths, isList := listFilePaths(flag.Get())
	if isList && paths == nil {
		return nil, nil // a list flag set to null
	}
	if len(paths) > 0 && originOf(flag) != requestflag.OriginCommandLine {
		return nil, errors.New("a file to send must be named on the command line")
	}
	contents := make([]any, len(paths))
	for index, path := range paths {
		if path == "" {
			return nil, errors.New("the path is empty")
		}
		var err error
		if contents[index], err = r.readParameterFile(path); err != nil {
			return nil, err
		}
	}
	if isList {
		return contents, nil
	}
	if len(contents) == 0 {
		return nil, nil
	}
	return contents[0], nil
}

// readPart returns the part of a flag's value at path, with each file reference in it replaced.
func (r *valueReader) readPart(flag cli.Flag, part any, path []string) (any, error) {
	switch typed := part.(type) {
	case string:
		if originOf(flag, path...) != requestflag.OriginCommandLine {
			return typed, nil
		}
		return r.readReference(typed)
	case *string:
		if typed == nil {
			return nil, nil
		}
		return r.readPart(flag, *typed, path)
	case map[string]any:
		if typed == nil {
			return nil, nil
		}
		object := make(map[string]any, len(typed))
		for name, field := range typed {
			value, err := r.readPart(flag, field, append(slices.Clone(path), name))
			if err != nil {
				return nil, err
			}
			object[name] = value
		}
		return object, nil
	}
	list := reflect.ValueOf(part)
	if list.Kind() != reflect.Slice {
		return part, nil
	}
	if list.IsNil() {
		return nil, nil // a list flag set to null
	}
	elements := make([]any, list.Len())
	for index := range elements {
		value, err := r.readPart(flag, list.Index(index).Interface(), append(slices.Clone(path), strconv.Itoa(index)))
		if err != nil {
			return nil, err
		}
		elements[index] = value
	}
	return elements, nil
}

// embedStyle says how a file's content becomes a value.
type embedStyle int

const (
	embedAuto   embedStyle = iota // as text when it is text, else as base64; open, where the body streams
	embedText                     // as text
	embedBase64                   // as base64
)

// readReference returns the content of the file a typed text refers to: `@path`, `@file://path` for text or
// `@data://path` for base64. `\@` stands for a plain `@`, and any other text is returned as it is.
func (r *valueReader) readReference(text string) (any, error) {
	if strings.HasPrefix(text, `\@`) {
		return text[1:], nil
	}
	reference, isReference := strings.CutPrefix(text, "@")
	if !isReference || reference == "" {
		return text, nil
	}
	style := embedAuto
	path := reference
	if rest, ok := strings.CutPrefix(reference, "file://"); ok {
		style, path = embedText, rest
	} else if rest, ok := strings.CutPrefix(reference, "data://"); ok {
		style, path = embedBase64, rest
	}
	var content any
	file, err := openFile(path)
	if err == nil {
		content, err = r.readFile(file, style)
	}
	if err != nil {
		return nil, fmt.Errorf(`%w (to send a text that starts with @, write \@)`, err)
	}
	return content, nil
}

// readParameterFile reads or opens the file of a file parameter; `-` is standard input, which can be read
// only once. A path that starts with `@` and names no file is read without the `@`, as other flags write one.
func (r *valueReader) readParameterFile(path string) (any, error) {
	if !binaryparam.IsStdin(path) {
		if rest, isReference := strings.CutPrefix(path, "@"); isReference {
			// Any failure counts: Windows calls an absolute path after `@` a bad name, not a missing file.
			if _, err := os.Stat(path); err != nil {
				path = rest
			}
		}
		file, err := openFile(path)
		if err != nil {
			return nil, err
		}
		return r.readFile(file, embedAuto)
	}
	if r.isStdinUsed {
		return nil, errors.New("only one file can be read from standard input")
	}
	r.isStdinUsed = true
	return r.readFile(io.NopCloser(r.stdin), embedAuto)
}

// openFile opens a file, and refuses a folder.
func openFile(path string) (io.ReadCloser, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	if info, err := file.Stat(); err != nil || info.IsDir() {
		return nil, errors.Join(fmt.Errorf("%s is a folder, not a file", path), err, file.Close())
	}
	return file, nil
}

// readFile returns an open file as style says, and closes it unless it is sent as it is.
func (r *valueReader) readFile(file io.ReadCloser, style embedStyle) (any, error) {
	if style == embedAuto && r.streams {
		r.files = append(r.files, file)
		return file, nil
	}
	defer file.Close()
	content, err := io.ReadAll(file)
	if err != nil {
		return nil, err
	}
	switch {
	case style == embedText && !utf8.Valid(content):
		return nil, errors.New("the file is not text: use @data:// to send it as base64")
	case style == embedText, style == embedAuto && isTextFile(content):
		return string(content), nil
	}
	return base64.StdEncoding.EncodeToString(content), nil
}

// isTextFile tells whether a file's content can be sent as text.
func isTextFile(content []byte) bool {
	return utf8.Valid(content) && bytes.IndexByte(content, 0) < 0
}
