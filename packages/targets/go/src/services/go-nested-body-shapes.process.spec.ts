import type { ISdkModel } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { GoSurface } from '../enums/go-surface.enum.js';
import {
  buildShapeModel,
  checkShapeSdk,
  createShapeWriter,
  toShapeGoTarget,
  writeShapeSdk,
} from '../test-support/go-shape-sdk.spec-support.js';

/**
 * An API whose every path begins with a page and whose body is one named object, as the status page's
 * own (F50): below that object a nullable `date`, a nullable enum, a map of enum values and a nullable
 * map of maps; in the answer a nullable `date`, a list of maps and a map of maps.
 */
const incidentsSpec = `openapi: 3.1.0
info: { title: Status, version: 1.0.0 }
paths:
  /pages/{page_id}/incidents:
    parameters:
      - { name: page_id, in: path, required: true, schema: { type: string } }
    post:
      operationId: createIncident
      parameters:
        - { name: Idempotency-Key, in: header, schema: { type: string } }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [incident]
              properties:
                incident:
                  type: object
                  required: [name]
                  properties:
                    name: { type: string }
                    day: { type: [string, 'null'], format: date }
                    impact: { type: [string, 'null'], enum: [minor, major, null] }
                    components:
                      type: object
                      additionalProperties: { type: string, enum: [operational, major_outage] }
                    metadata:
                      type: [object, 'null']
                      additionalProperties: { type: object, additionalProperties: true }
                    links:
                      type: array
                      items: { type: object, additionalProperties: true }
      responses:
        '201':
          description: The incident.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Incident' }
components:
  schemas:
    Incident:
      type: object
      required: [id, day, impacts, metadata]
      properties:
        id: { type: string }
        day: { type: [string, 'null'], format: date }
        impacts: { type: array, items: { type: object, additionalProperties: true } }
        metadata:
          type: object
          additionalProperties: { type: object, additionalProperties: true }
`;

/** The config, on v2, the only surface that writes these shapes. */
const incidentsConfig = [
  'organization: { name: petstore }\n',
  'environments: { production: https://status.invalid }\n',
  'resources:\n  incidents:\n    models: { incident: Incident }\n    methods:\n',
  '      create: post /pages/{page_id}/incidents\n',
  toShapeGoTarget(GoSurface.v2),
].join('');

/** The SDK's own test: what is sent for each shape, and what is read of the answer. */
const incidentsGoTest = `package petstore_test

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"example.invalid/petstore-go"
	"example.invalid/petstore-go/option"
	"example.invalid/petstore-go/packages/param"
)

func TestNestedBodyShapes(t *testing.T) {
	seen := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		seen = append(seen, r.URL.Path+" "+r.Header.Get("Idempotency-Key")+" "+string(body))
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":"i1","day":"2026-06-01","impacts":[{"type":"page"}],"metadata":{"jira":{"issue":7}}}\`))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	ctx := context.Background()
	incident, err := client.Incidents.New(ctx, "p1", petstore.IncidentNewParams{
		Incident: petstore.IncidentNewParamsIncident{
			Name:       "Search is slow",
			Day:        param.NewOpt(time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)),
			Impact:     "major",
			Components: map[string]string{"c1": "major_outage"},
			Metadata:   map[string]map[string]any{"jira": {"issue": 7}},
			Links:      []map[string]any{{"url": "u"}},
		},
		IdempotencyKey: petstore.String("k1"),
	})
	if err != nil {
		t.Fatalf("new %v", err)
	}
	if incident.Day.Format("2006-01-02") != "2026-06-01" || incident.Impacts[0]["type"] != "page" || incident.Metadata["jira"]["issue"] != float64(7) {
		t.Fatalf("incident %#v", incident)
	}
	cleared := petstore.IncidentNewParamsIncident{
		Name:     "Search is slow",
		Day:      param.Null[time.Time](),
		Metadata: param.NullMap[map[string]map[string]any](),
	}
	cleared.SetExtraFields(map[string]any{"impact": nil})
	if _, err = client.Incidents.New(ctx, "p1", petstore.IncidentNewParams{Incident: cleared}); err != nil {
		t.Fatalf("new %v", err)
	}
	want := []string{
		\`/pages/p1/incidents k1 {"incident":{"name":"Search is slow","day":"2026-06-01","components":{"c1":"major_outage"},"impact":"major","links":[{"url":"u"}],"metadata":{"jira":{"issue":7}}}}\`,
		\`/pages/p1/incidents  {"incident":{"name":"Search is slow","day":null,"metadata":null,"impact":null}}\`,
	}
	for i, expected := range want {
		if seen[i] != expected {
			t.Errorf("request %d\\n got %s\\nwant %s", i, seen[i], expected)
		}
	}
}

func TestReadsDatesBackIntoParams(t *testing.T) {
	for sent, want := range map[string]string{
		"2026-06-01":           "2026-06-01T00:00:00Z",
		"2026-06-01T12:30:00Z": "2026-06-01T12:30:00Z",
	} {
		var read petstore.IncidentNewParamsIncident
		if err := json.Unmarshal([]byte("{\\"name\\":\\"n\\",\\"day\\":\\""+sent+"\\"}"), &read); err != nil {
			t.Fatalf("read %s: %v", sent, err)
		}
		if got := read.Day.Value.Format(time.RFC3339); !read.Day.Valid() || got != want {
			t.Errorf("day %s was read as %s", sent, got)
		}
	}
	var cleared petstore.IncidentNewParamsIncident
	if err := json.Unmarshal([]byte(\`{"name":"n","day":null}\`), &cleared); err != nil {
		t.Fatalf("read null: %v", err)
	}
	if !param.IsNull(cleared.Day) {
		t.Errorf("null was read as %#v", cleared.Day)
	}
}
`;

describe('the shapes below a named body object, on v2 (UNCONFIRMED compositions of pinned rules)', () => {
  const goWriter = createShapeWriter();
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    model = await buildShapeModel(incidentsSpec, incidentsConfig);
    files = await writeShapeSdk(goWriter, model);
  });

  it('refuses none of them', () => {
    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([]);
  });

  it('writes a date as a tagged time.Time, a nullable enum as its string and maps inside lists and maps', () => {
    const source = files.find(({ path }) => path === 'incident.go')?.content ?? '';

    for (const field of [
      /Day +time\.Time +`json:"day" api:"required" format:"date"`/,
      /Impacts +\[\]map\[string\]any +`json:"impacts" api:"required"`/,
      /Metadata +map\[string\]map\[string\]any +`json:"metadata" api:"required"`/,
      /Day +param\.Opt\[time\.Time\] +`json:"day,omitzero" format:"date"`/,
      /\/\/ Any of "minor", "major"\. To send null, call\n\t\/\/ SetExtraFields\(map\[string\]any\{"impact": nil\}\) on this struct\.\n\tImpact +string +`json:"impact,omitzero"`/,
      /\/\/ Any of "operational", "major_outage"\.\n\tComponents +map\[string\]string +`json:"components,omitzero"`/,
      /Links +\[\]map\[string\]any +`json:"links,omitzero"`/,
      /Metadata +map\[string\]map\[string\]any +`json:"metadata,omitzero"`/,
    ]) {
      expect(source).toMatch(field);
    }
  });

  it('refuses the maps no query string is shown to send', async () => {
    const query = incidentsSpec.replace(
      '        - { name: Idempotency-Key,',
      `        - name: nested
          in: query
          style: deepObject
          schema: { type: object, additionalProperties: { type: object, additionalProperties: { type: string } } }
        - name: states
          in: query
          style: deepObject
          schema: { type: object, additionalProperties: { type: string, enum: [a, b] } }
        - { name: Idempotency-Key,`,
    );

    const shapes = goWriter.inspect(await buildShapeModel(query, incidentsConfig)).shapes;

    expect(shapes.map(({ description }) => description)).toEqual([
      'method incidents.create: query parameter nested',
      'method incidents.create: query parameter states',
    ]);
  });

  it(
    'sends each shape, null included, and reads the answer, gofmt- and vet-clean',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      await expect(checkShapeSdk(files, 'nested_test.go', incidentsGoTest)).resolves.toEqual([]);
    },
  );
});
