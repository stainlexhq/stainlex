// The helpers of the stainlex conformance driver for a generated Go SDK (M5 task 461): the client
// and request options, the result and error reports, and the argument readers calls.go uses. Like
// main.go, it is the same for every SDK and both surfaces.

package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"time"

	sdk "stainlex.invalid/runtime"
	"stainlex.invalid/runtime/option"
)

// builtInClientOption maps a neutral client option every SDK takes to its option functions. The
// neutral log_level has no Go equivalent, since the Go SDK has no logger (F20 divergence, M5 task
// 462), so it is dropped; any other name is an error naming it.
func builtInClientOption(name string, value json.RawMessage) ([]option.RequestOption, error) {
	switch name {
	case "base_url":
		text, err := decodeOption[string](name, value)
		return []option.RequestOption{option.WithBaseURL(text)}, err
	case "default_headers":
		return headerOptions(name, value)
	case "default_query":
		query, err := decodeOption[map[string]string](name, value)
		opts := []option.RequestOption{}
		for _, key := range sortedKeys(query) {
			opts = append(opts, option.WithQuery(key, query[key]))
		}
		return opts, err
	case "max_retries", "timeout":
		return limitOption(name, value)
	case "log_level":
		return nil, nil
	default:
		return nil, errors.New("unknown client option " + name)
	}
}

// requestOptions maps a call's neutral request options to option functions, by name: the SDK's
// own through requestOption (calls.go), the rest built in.
func requestOptions(values map[string]json.RawMessage) ([]option.RequestOption, error) {
	opts := []option.RequestOption{}
	for _, name := range sortedKeys(values) {
		named, err := requestOption(name, values[name])
		if err != nil {
			return nil, err
		}
		opts = append(opts, named...)
	}
	return opts, nil
}

// builtInRequestOption maps a neutral request option every SDK takes to its option functions; any
// other name is an error naming it.
func builtInRequestOption(name string, value json.RawMessage) ([]option.RequestOption, error) {
	switch name {
	case "headers":
		return headerOptions(name, value)
	case "max_retries", "timeout":
		return limitOption(name, value)
	default:
		return nil, errors.New("unknown request option " + name)
	}
}

// headerOptions sets each header, and removes one whose value is null.
func headerOptions(name string, value json.RawMessage) ([]option.RequestOption, error) {
	headers, err := decodeOption[map[string]*string](name, value)
	opts := []option.RequestOption{}
	for _, key := range sortedKeys(headers) {
		if headers[key] == nil {
			opts = append(opts, option.WithHeaderDel(key))
		} else {
			opts = append(opts, option.WithHeader(key, *headers[key]))
		}
	}
	return opts, err
}

// limitOption maps max_retries to option.WithMaxRetries and timeout, in milliseconds, to
// option.WithRequestTimeout.
func limitOption(name string, value json.RawMessage) ([]option.RequestOption, error) {
	count, err := decodeOption[int64](name, value)
	if name == "max_retries" {
		return []option.RequestOption{option.WithMaxRetries(int(count))}, err
	}
	return []option.RequestOption{option.WithRequestTimeout(time.Duration(count) * time.Millisecond)}, err
}

func decodeOption[T any](name string, value json.RawMessage) (T, error) {
	var decoded T
	if err := json.Unmarshal(value, &decoded); err != nil {
		return decoded, fmt.Errorf("option %s: %w", name, err)
	}
	return decoded, nil
}

// rawResult reports a model by the JSON the API sent for it.
func rawResult(raw string) callOutcome {
	return callOutcome{Result: json.RawMessage(raw)}
}

// rawListResult reports a list of models by the JSON the API sent for each.
func rawListResult(raws []string) callOutcome {
	items := make([]json.RawMessage, 0, len(raws))
	for _, raw := range raws {
		items = append(items, json.RawMessage(raw))
	}
	text, err := json.Marshal(items)
	if err != nil {
		return callOutcome{fault: err.Error()}
	}
	return callOutcome{Result: text}
}

// rawPagesResult reports each page's items by the JSON the API sent for each.
func rawPagesResult(pages [][]string) callOutcome {
	results := make([]json.RawMessage, 0, len(pages))
	for _, raws := range pages {
		outcome := rawListResult(raws)
		if outcome.fault != "" {
			return outcome
		}
		results = append(results, outcome.Result)
	}
	text, err := json.Marshal(results)
	if err != nil {
		return callOutcome{fault: err.Error()}
	}
	return callOutcome{Result: text}
}

// valueResult reports any other result as Go encodes it.
func valueResult[T any](res *T, err error) callOutcome {
	if err != nil {
		return errorOutcome(err)
	}
	text, err := json.Marshal(*res)
	if err != nil {
		return callOutcome{fault: err.Error()}
	}
	return callOutcome{Result: text}
}

// itemStream is a stream of the SDK: ssestream.Stream and jsonl.Stream both have this method set.
type itemStream[T any] interface {
	Next() bool
	Current() T
	Err() error
	Close() error
}

// streamResult reports a stream's items by the JSON the API sent for each, or as Go encodes an item
// that keeps none (a plain string event), read with Next and Current until the stream ends or
// breakAfter items are read, when it is not zero; the stream is then closed, which releases a
// connection left unread.
func streamResult[T any](stream itemStream[T], breakAfter int) callOutcome {
	defer stream.Close()
	items := []string{}
	for (breakAfter == 0 || len(items) < breakAfter) && stream.Next() {
		if model, isModel := any(stream.Current()).(interface{ RawJSON() string }); isModel {
			items = append(items, model.RawJSON())
			continue
		}
		text, err := json.Marshal(stream.Current())
		if err != nil {
			return callOutcome{fault: err.Error()}
		}
		items = append(items, string(text))
	}
	if err := stream.Err(); err != nil {
		return errorOutcome(err)
	}
	return rawListResult(items)
}

// emptyResult reports a method with no response.
func emptyResult(err error) callOutcome {
	if err != nil {
		return errorOutcome(err)
	}
	return callOutcome{Result: json.RawMessage("null")}
}

// errorOutcome classifies an error. The SDK's one error type is a status error of class "api",
// since the Go SDK has no per-status error types (go-output-observed-v1, "Errors"). A cancelled
// context is an abort, a deadline a timeout, any other transport error a connection error.
func errorOutcome(err error) callOutcome {
	var apiError *sdk.Error
	if errors.As(err, &apiError) {
		status := apiError.StatusCode
		errorClass := "api"
		return callOutcome{Error: &driverError{Kind: "status", ClassName: "Error", Message: err.Error(), Status: &status, ErrorClass: &errorClass}}
	}
	kind := "client"
	var urlError *url.Error
	switch {
	case errors.Is(err, context.Canceled):
		kind = "abort"
	case errors.Is(err, context.DeadlineExceeded):
		kind = "timeout"
	case errors.As(err, &urlError):
		kind = "connection"
	}
	return callOutcome{Error: &driverError{Kind: kind, ClassName: fmt.Sprintf("%T", err), Message: err.Error()}}
}

// checkArgs refuses an argument the method does not take.
func checkArgs(args map[string]json.RawMessage, known ...string) error {
	for _, name := range sortedKeys(args) {
		if !slices.Contains(known, name) {
			return errors.New("unknown argument " + name)
		}
	}
	return nil
}

// decodeArg reads one argument, reporting whether it was given; a required one must be.
func decodeArg[T any](args map[string]json.RawMessage, name string, required bool, dst *T) (bool, error) {
	raw, ok := args[name]
	if !ok {
		if required {
			return false, errors.New("missing argument " + name)
		}
		return false, nil
	}
	if err := json.Unmarshal(raw, dst); err != nil {
		return true, fmt.Errorf("argument %s: %w", name, err)
	}
	return true, nil
}

// requireArg reads a path argument.
func requireArg[T any](args map[string]json.RawMessage, name string) (T, error) {
	var value T
	_, err := decodeArg(args, name, true, &value)
	return value, err
}

// setField reads one v1 params field as its value type and sets it through the SDK's F, or Null
// for a JSON null.
func setField[F any, T any](args map[string]json.RawMessage, name string, required bool, dst *F, wrap func(T) F, null func() F) error {
	var raw json.RawMessage
	given, err := decodeArg(args, name, required, &raw)
	if err != nil || !given {
		return err
	}
	if string(raw) == "null" {
		*dst = null()
		return nil
	}
	var value T
	if err := json.Unmarshal(raw, &value); err != nil {
		return fmt.Errorf("argument %s: %w", name, err)
	}
	*dst = wrap(value)
	return nil
}

// setElements sets the v1 params field that holds a list of objects sent whole (M18 task 1334):
// a v1 params form cannot be decoded from JSON, so build makes each element from its own arguments.
func setElements[E any](args map[string]json.RawMessage, name string, required bool, dst *[]E, build func(map[string]json.RawMessage) (E, error)) error {
	var items []map[string]json.RawMessage
	given, err := decodeArg(args, name, required, &items)
	if err != nil || !given {
		return err
	}
	elements := make([]E, 0, len(items))
	for _, item := range items {
		element, err := build(item)
		if err != nil {
			return fmt.Errorf("argument %s: %w", name, err)
		}
		elements = append(elements, element)
	}
	*dst = elements
	return nil
}

// setRawField sets one v1 params field of a model type through the SDK's Raw, which sends the
// argument's JSON as it is: a v1 params struct cannot be decoded from JSON.
func setRawField[F any](args map[string]json.RawMessage, name string, required bool, dst *F, wrap func(any) F) error {
	var raw json.RawMessage
	given, err := decodeArg(args, name, required, &raw)
	if err == nil && given {
		*dst = wrap(raw)
	}
	return err
}
