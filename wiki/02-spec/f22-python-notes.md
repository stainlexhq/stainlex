---
id: F22
title: Python target, dated update notes
status: notes
area: target
phase: 2
depends_on: [F22]
stainless_keys: []
---

# Python target: dated update notes (2026-11-10)

Dated notes moved out of [Python target](f22-python.md) to keep that page under the 400-line budget, as the other F22
notes pages were. Front matter and `stainless_keys` stay on the main page. The sections below are verbatim.

## Update, 2026-11-10: settled from the observed output

Source: the observed Python SDKs (A anthropic-sdk-python `40155da`, I isaacus-python `12b6674`, O OneBusAway
python-sdk `b90fe1f`), as recorded in [part 1](../03-stainless-reference/python-output-observed-v1.md) and [part 2](../03-stainless-reference/python-output-observed-v1-2.md), retrieved 2026-11-10. A bannered file
counts directly. A bannerless runtime file counts only where I and O agree
([design §3.4](../07-implementation/phase-2/m4-design-v1.md), controller note of 2026-11-10). The text above is
left as written; this section supersedes it where they differ.

**Settled**
- **Streaming is `stream=True` overloads, not separate methods.** One method carries three `@overload` signatures
  (`stream: Literal[False] | Omit` returning the model, `Literal[True]` returning `Stream[...]`, `bool` returning the
  union) and one implementation, in the sync class and again in the async class, with `AsyncStream` on the async side
  ([part 2](../03-stainless-reference/python-output-observed-v1-2.md), topic 7, `A resources/completions.py:48,154,260,366@40155da`; bannered). The params file splits into
  a base type, `...NonStreaming`, `...Streaming` and their union (`A types/completion_create_params.py:26-136@40155da`).
  The runtime tail of the [F14](f14-streaming-and-websockets.md) row above, "separate streaming methods where the
  endpoint always streams", is withdrawn. A's `messages.stream()` helper is hand-written
  (`A resources/messages/messages.py:1031@40155da`, over tier-3 `lib/`), so it is not generated shape.
  [targets/python.md](../03-stainless-reference/targets/python.md) is corrected to match.
- **`python_version_range` default.** `requires-python` is `>= 3.9` in all three SDKs, with classifiers 3.9 to 3.14
  ([part 1](../03-stainless-reference/python-output-observed-v1.md), topic 2, `A pyproject.toml@40155da`, same in I and O). The documented schema default is `>= 3.9`
  ([targets/python.md](../03-stainless-reference/targets/python.md) line 129, `[SCH]`), and the observed value agrees,
  so the stainlex default for a new SDK is `>=3.9`. Not observed: a pinned config with the key unset.
- **Retry values.** Defaults are 2 retries, a 0.5 s first delay and an 8 s cap
  (`A _constants.py:10,13-14@40155da`, equal in I; bannered). The delay is `min(0.5 * 2**n, 8.0)` times
  `1 - 0.25 * random()`, so jitter only shortens it. `retry-after-ms` is read first, then `retry-after` (seconds or
  an HTTP date), and a value above 0 and up to 60 s is used as is. A request retries on a timeout, a transport error,
  `x-should-retry`, 408, 409, 429 and 5xx. The loop is `max_retries + 1` attempts. I and O have the same logic
  (`I _base_client.py:725,767,771,984@12b6674`, `O _base_client.py:729,771,775,988@b90fe1f`), so this passes the
  I-and-O test ([part 1](../03-stainless-reference/python-output-observed-v1.md), topic 4). It agrees with [F12](f12-retries-timeouts-idempotency.md).
- **Timeout values.** Stock default is 60 s with a 5 s connect timeout, and a pool of 100 connections with 20 kept
  alive (`I _constants.py:6-11@12b6674`; bannered). A's 600 s, 1000 and 100 are customer-tuned
  (`A _constants.py:8-11@40155da`). The README text reads the constant.
- **Idempotency header: generated, never sent.** A key `stainless-python-retry-<uuid>` is generated once per non-GET
  request, and it is sent only when `_idempotency_header` is set. That attribute is `None` in all three SDKs
  (`A _base_client.py:396,456,839@40155da`, `I _base_client.py:391@12b6674`, `O _base_client.py:391@b90fe1f`). So no stock SDK sends an idempotency
  header. How the header name is configured stays UNCONFIRMED.
- **Query default.** The runtime `Querystring` defaults to `array_format="repeat"` and `nested_format="brackets"`
  (`I _qs.py:30-31@12b6674`, `O _qs.py:26-27@b90fe1f`, and `A _qs.py:23-31@40155da`; the three agree, so the bannerless file passes the I-and-O test; [part 2](../03-stainless-reference/python-output-observed-v1-2.md), topic 11). This contradicts the docs' comma default. An API can override
  it in the client: the client's `qs` property sets it: I and A emit `comma`
  (`I _client.py:139-140@12b6674`, `A _client.py:152-153@40155da`; bannered) and O emits `repeat`
  (`O _client.py:362-363@b90fe1f`; bannered). `indices` is implemented in A and O and raises `NotImplementedError` in I
  (`I _qs.py:103-104@12b6674`), so it is a newer-vintage feature and stainlex implements it.

**Checked and unchanged: the Rye or uv edition rule.** The rule above is Rye under `python.2025-10-08` and uv from
`python.2025-11-20`. No fixture names an edition: `.stats.yml` carries no edition key in A and I and only the endpoint
count in O ([part 1](../03-stainless-reference/python-output-observed-v1.md), drift row 8), and the configs are not in the evidence. The observations do not contradict
the rule. I and O (Feb and Aug 2026) use Rye and A uses uv (switched at 0.52.2, `A CHANGELOG.md:829@40155da`). This is
consistent with "no edition and no `use_uv` gives Rye", provided A's config sets an edition or `use_uv`, which is
unknown. The rule is therefore not corrected and not confirmed by a fixture.

**Still UNCONFIRMED**
1. What a fixture's config sets for edition or `use_uv`. Needs the isaacus config (pinned, task 303) read against I's
   Rye output.
2. How the idempotency header name is configured.
3. Webhooks, WebSockets and generated `environments`: no observed SDK has any ([part 2](../03-stainless-reference/python-output-observed-v1-2.md), topic 10).
4. Offset and limit pagination classes, and what triggers the JSONL decoder (A only).
5. What config decides the `Resource` class-name suffix (I and O have it, A does not).


## Update, 2026-11-10: the skeleton's own wording (ruling ON-27)

The Python walking skeleton (M4 task 325) emits a few strings that stainlex wrote itself, because the observed pages
record no generated text for them. Under ruling ON-27 such wording is allowed only as a recorded divergence. These are
the recorded divergences:

| Where | Stainlex's wording | Why it is not the observed text |
|---|---|---|
| `_client.py`, the constructor's docstring | Builds the client. An option not given falls back to its environment variable, else its default. | The observed docstring names the environment variables (topic 3), but its text is not recorded |
| `_client.py`, a missing required credential | The `<option>` client option must be set, by the argument or `<VARIABLE>`. | A missing key raises the package's error at construction (`I _client.py:76-80@12b6674`); its text is not recorded |
| `resources/<name>.py`, an empty path parameter | `<param>` must be a non-empty string, not `<value>` | The guard raises `ValueError` with a fixed message (part 2, topic 6); its text is not recorded |
| `_base_client.py`, `max_retries=None` | max_retries cannot be None; give 0 to turn retries off | `None` raises `TypeError` in the constructor (part 1, topic 4); its text is not recorded |
| `resources/<name>.py`, the comment before the keyword tail | Extra request parameters, for anything the arguments above do not cover. | The observed comment is paraphrased, not recorded (part 2, topic 6) |

`Request timed out.` and `Connection error.` are not on this list: they are observed (part 2, update of 2026-11-10).
M5 replaces each row once the observed text is recorded on an evidence page.

## Status 2026-12-24: pagination (M18 task 1399)

Python writes every pagination kind and option F13 defines: `cursor` (previous cursor, `has_next_page`, body cursor),
`cursor_id`, `cursor_url` (a field or the `Link` header), `page_number` (with and without a current page or total),
`offset` (with a total, none or a start field), `fake_page` (an object or an array), header and nested fields, and
`continue_on_empty_items`. Only a body offset, a nested request or header field and I1 stay refused. The table of each
kind's source page is on [F13 notes](f13-pagination-notes.md). No `f13-*` scenario keeps a Python `notWritten`
exception. Two Python divergences are recorded: `f13-acceptance-3` and `f13-cursor-url-query-authoritative` (the base
client lays the next URL's query over the call's). The compositions with no pin are U-21 to U-27, U-47 to U-49 in the
[register](../07-implementation/phase-3/m18-python-go-gaps-design-appendix-v1.md).

**Note, 2026-12-25 (D129, D168).** The writer gaps with no pinned evidence (an operation's `deprecated: true` writes nothing, a scalar header parameter is refused; D116) are owned by `phase 4`, as the open-entry list of [F22](f22-python.md) says.
