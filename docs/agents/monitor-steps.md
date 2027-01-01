---
title: stainlex monitor, reusing steps and Basic auth, a guide for AI agents
---
# stainlex monitor: reusing steps and Basic auth

This page extends [the monitor guide](monitor.md), sections 2 and 3. Read that first.

## A `use` step

A `use` step runs another check's steps in its place, as a Runscope subtest runs another test:

```yaml
name: orders
variables:
  userId: u1
steps:
  - use: login
  - request:
      method: GET
      url: https://api.example.test/orders
      headers:
        x-token: "{{token}}"
```

- It takes only `use` (the other check's `name`), `variables`, `name` and `note`.
- `variables` are set once the used steps have run, each a template read then: `ownerMail: "{{mailFromResult}}"`
  makes a value the used check extracted visible under another name. A name with no value fails the last used step
  as `unresolvedVariable`.
- The used steps run inline, in this check's environment and with its variables, so they see every variable set before
  the `use`, and every value they extract (`token` above) is visible to the steps after it.
- The used check's own `variables` apply under this check's: a name both declare takes this check's value. Its
  `environment`, `schedule` and `retries` do not apply; its steps keep their own timeouts. Every `{{env.NAME}}` the used check reads must be set for this check to run.
- In reports each used step is numbered in this check's run and labelled `login / <its label>`.
- A `use` inside a used check is expanded too.

## `basicAuth` on a request

`basicAuth` builds the `Authorization: Basic` header at run time from a username and a password, each a template:

```yaml
steps:
  - request:
      method: GET
      url: https://api.example.test/me
      basicAuth:
        username: "{{ownerMail}}"
        password: "{{env.API_PASSWORD}}"
```

- The header is `Basic` and the base64 of the resolved `username:password` (UTF-8). A `{{name}}` with no value fails
  the step as `unresolvedVariable` before anything is sent.
- It replaces an `Authorization` header the environment sets; an `Authorization` in the step's own `headers` wins.
- The password is a secret: write `{{env.NAME}}` or a variable, never a literal (`Monitor/LiteralSecret`). The
  header's value is never printed.

## `equals` with a number in the response

`equals` compares a JSON number in the response with a text `value` as numbers: `{ source: json, path: $.remaining,
is: equals, value: "{{count}}" }` holds for `"remaining": 5` when `count` is `5`. Every operator built on `equals`
follows the same rule: `notEquals`, `contains` on an array and `hasValue`. Text against text stays text (`"01234"` does
not equal `"1234"`), and `contains` and `notContains` on a string, `hasKey` and header `equals` read the value as
text.

## The headers stainlex sends

So that you can tell monitor traffic apart in your own logs, every check request (`request` and `call` steps; not
Slack, not the Runscope API) carries four default headers:

| Header | Value |
|---|---|
| `user-agent` | `stainlex-monitor/<stainlex CLI version>` |
| `x-stainlex-monitor-check` | the check's `name` |
| `x-stainlex-monitor-step` | the 1-based step number |
| `x-stainlex-monitor-attempt` | the attempt number, 1 for the first |

Precedence, lowest first: these defaults, then the environment's `headers`, then the step's `headers`. A header of the
same name (case-insensitive) replaces the default, including `user-agent`:

```yaml
steps:
  - request:
      method: GET
      path: /v1/cards
      headers:
        user-agent: acme-synthetic-check
        x-request-source: monitor
```

The values carry no secret. These header names are provisional until the names page is settled.

## Diagnostics

| Code | Severity | Fix |
|---|---|---|
| `Monitor/UsedCheckUnknown` | Error | A `use` step names a check that no valid check file declares, directly or through another check's `use`. Fix the name, or add the check; for an imported Runscope subtest, import the test the import report lists. The check is left out of the run. |
| `Monitor/UsedCheckCycle` | Error | `use` steps run in a cycle: a check uses itself, or `a` uses `b` and `b` uses `a`. Remove one `use` from the cycle. Each check in it is left out of the run. |
