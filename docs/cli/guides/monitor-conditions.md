---
title: Skip API monitor steps with conditions
description: "Run a block of stainlex monitor steps only when a condition holds, read the skipped steps in a report, and find the Runscope steps the importer could not convert."
order: 10
group: Monitor guides
---

# Skip API monitor steps with conditions

A condition block runs its steps only when a comparison holds, as a Runscope condition step does. Use it for a step that makes sense only in some states: refund a payment only when it was captured, or clean up only when an earlier step created something.

## Write a block

```yaml
name: payment-refund
steps:
  - name: create payment
    request: { method: POST, path: "/payments", json: { amount: 100 } }
    extract:
      - { from: json, path: $.status, as: paymentStatus }
      - { from: json, path: $.id, as: paymentId }
  - name: refund only when captured
    if: { left: "{{paymentStatus}}", is: equals, right: captured }
    steps:
      - request: { method: POST, path: "/payments/{{paymentId}}/refund" }
        assert: [{ source: status, is: equals, value: 201 }]
```

The block is a step of its own with `if` and `steps`, and optionally `name` and `note`. Nothing else goes on it.

- `left` and `right` are templates: `{{variable}}` from an earlier extraction or `variables`, and `{{env.NAME}}`. `right` may also be a number, a boolean or `null`.
- `is` takes the operators an assertion takes: `equals`, `notEquals`, `contains`, `notContains`, `hasKey`, `hasValue`, `lessThan`, `lessThanOrEqual`, `greaterThan`, `greaterThanOrEqual`, and the four that take no `right`: `empty`, `notEmpty`, `isNull` and `isNumber`. Giving `right` to one of those four, or leaving it out of another, is a check-file error. The comparison is the assertions' own, so a condition and an assertion with the same operator always agree.
- `steps` holds 1 to 100 steps of any kind except another `if`: `request`, `call`, `pause` or `use`. The check's limit of 100 steps counts the block's steps.
- A block runs with the variables set at the moment it is reached. It is decided again on every retry attempt, with that attempt's variables.
- Blocks are plain data, so they run on every runner, including Cloudflare Workers. `monitor generate` does not write them. `stainlex monitor schema` includes them.

## What a false condition does

When the comparison does not hold, the block's steps are `skipped` with the reason, never failed, and the check's result comes from its other steps. The block's own step passes and records its evidence: the resolved `left` and `right` (redacted), the operator and whether it held.

Where you see it:

- The report's block step carries the `condition` evidence, in `--format json` and in the HTML report.
- The Slack card, the HTML report and `monitor explain` add one line per false block, such as `condition false: steps 4–6 skipped`.

A template with no value (a `{{variable}}` that nothing set before the block) fails the check at the block as `unresolvedVariable` and raises `Monitor/ConditionUnresolved` (an Error). Set or extract the variable before the block.

A check whose steps were all skipped for another reason, such as an unconverted marker (below), is `skipped`, and a skipped check fails the run.

## Runscope conditions and markers

`stainlex monitor import runscope` writes a Runscope `condition` step as a block: `left_value` becomes `left`, `right_value` becomes `right`, `comparison` becomes `is`, and each embedded step is converted as it would be outside a block. The import report grades the comparison like an assertion's: a name the mapping page confirms is `exact`, one it does not is `withChanges` and says it is unconfirmed, and `equal_number` becomes `equals` on text, with a note that Runscope may compare numbers. The Runscope field names come from the API documentation; no real export has confirmed them yet (UNCONFIRMED, [M17 design 2 §8.2](../../../wiki/07-implementation/phase-3/m17-monitor-gaps-design-2-v1.md)).

Whatever the importer cannot convert is no longer left out of the file. It is marked where it was, so the file says what is missing:

```yaml
- name: ghost browser run
  unconverted:
    from: runscope
    stepType: ghost-inspector
    sourcePath: /steps/4
    reason: <why it could not be converted>
    action: <what to do by hand>
```

- A **step marker** (`unconverted:` on a step) holds the source step's type, its pointer in the export, the reason and the action. It takes only `name` and `note` beside it. A step inside a condition block that cannot convert is a marker inside the block. A condition whose comparison is missing or unknown becomes one marker for the whole block.
- A **check marker** is a top-level `unconverted:` list of `{ from, field, sourcePath, reason, action }` for settings that did not convert, such as an environment's `verify_ssl: false`.
- A marker holds plain text only. No part of the original JSON is copied into it, because that JSON can hold secrets.
- Every item the import report lists as manual has exactly one marker. The report's "Markers written" section lists each marker with its file and line.

Markers are never run:

- A marker step is `skipped` with its reason, and a run raises one `Monitor/StepUnconverted` Warning per check naming each marker step.
- A check with a check marker list raises one `Monitor/CheckUnconverted` Note per run.
- A check whose every step is a marker runs nothing, so it is `skipped`, which fails the run and alerts "was skipped". That is deliberate: the check does nothing until you convert it.
- A top-level marker after a false block is not counted as one of the block's skipped steps.

Rebuild the step by hand and delete its marker. Deleting a marker is how you say it is handled.

## See also

- [`monitor import runscope`](../commands/monitor-import-runscope.md) and the [Runscope migration quickstart](../quickstarts/migrate-from-runscope.md)
- [`monitor explain`](../commands/monitor-explain.md)
- [Send monitor alerts to Slack, email, PagerDuty and webhooks](monitor-alert-channels.md)
- [Reusing steps with `use`](../../agents/monitor-steps.md)

## Locations and alert channels

The importer reports an environment's `regions` and `remote_agents` as manual items and converts neither: a check runs from one location, where it is run. To run from several places, run the checks from several runners and give each a location, as in [Run checks from several locations and alert once](monitor-locations.md). A remote agent's equivalent is the stainlex daemon run in the same network. The importer also writes alert channels into `config.yml`; see [Send API monitor alerts](monitor-alert-channels.md#channels-from-a-runscope-import).
