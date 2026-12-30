---
id: F22
title: Python target
status: built
area: target
phase: 2
depends_on: [F3, F10, F11, F12, F13, F14, F15, F16, F17, F18, F19, F20, F34, F35]
stainless_keys: [targets.python, targets.python.package_name, targets.python.project_name, targets.python.options.use_uv, targets.python.options.python_version_range, targets.python.options.websockets_extra_name, targets.python.options.standardwebhooks_extra_name, client_settings.python.default_http_limits, client_settings.python.default_http_limits.max_connections, client_settings.python.default_http_limits.max_keepalive_connections, client_settings.python.default_http_limits.keepalive_expiry, settings.python.license_classifier, targets.python.options.use_eager_iterables, readme.example_requests.python.raw_streaming_response, readme.example_requests.python.raw_streaming_response.type, readme.example_requests.python.raw_streaming_response.endpoint, readme.example_requests.python.raw_streaming_response.params, readme.example_requests.python.raw_streaming_response.assign_to, readme.example_requests.python.raw_streaming_response.response_property]
open_in_later_phase:
  - criterion: The config choosing library delegation or a hand-written webhook check; the default names of the webhooks extra and the WebSocket extra
    owner: phase 4
    reason: re-check on new evidence (the F22 M5a note, 2026-11-10)
  - criterion: Whether `unwrap` and `verify_signature` are fixed output or come from method config; WebSocket reconnect, ping or backoff and naming
    owner: phase 4
    reason: re-check on new evidence (the F22 M5a note, 2026-11-10)
  - criterion: `{var}` server variables, per-environment variables and the OAuth client credentials shape
    owner: phase 4
    reason: re-check on new evidence (the F22 M5a note, 2026-11-10)
  - criterion: `use_eager_iterables` and the README organisation files, `MIGRATION.md` and `scripts/mock-spec.json`
    owner: phase 4
    reason: re-check on new evidence (the F22 M5a note, 2026-11-10)
  - criterion: The 10 check 2 rows on lumaai-python, additive optional keyword arguments from a newer runtime vintage
    owner: phase 4
    reason: re-check on new evidence (D109, 2026-12-06)
  - criterion: An operation's `deprecated: true` writes nothing, and a scalar header parameter is refused (`Unsupported/NotYetWritten`)
    owner: phase 4
    reason: D116 (the user, 2026-12-06); no pinned Python SDK shows either, so the gap and the refusal stay
---

# F22 — Python target

**Area: target · Phase 2 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature is the Python target writer: it turns the SDK model into a typed Python package built on
**httpx** and **Pydantic**, with a synchronous and an asynchronous client
([P4](../01-principles/principles.md)). It is one of the three v1 SDK targets
([D3](../06-decisions/decision-log.md)).

**Must do**
- **Supported Python.** Emit `requires-python` from `options.python_version_range` when set. Stainless
  did not document its default range (**UNCONFIRMED**); baseline repos show `>=3.9` (lithic-python,
  older Rye-based output) and `>=3.10` (openai-python, uv-based). Stainlex defaults to the lower bound
  the migrated SDK already declares, and to `>=3.9` for a new SDK until the Stainless default is
  confirmed.
- **Dependencies:** httpx, pydantic (v1.9 to below v3, both majors supported), anyio, distro, sniffio and
  typing-extensions. Optional extras: `aiohttp` (an aiohttp-backed async transport) and a webhooks extra
  when a `webhook_unwrap` method exists ([lithic-python](https://github.com/lithic-com/lithic-python)).
- **Package layout**, matching lithic-python:
  - `src/<package_name>/` with `_client.py`, `_base_client.py`, `_models.py`, `_types.py`,
    `_exceptions.py`, `_streaming.py`, `_files.py`, `_response.py`, `_qs.py`, `_utils/`, `pagination.py`,
    `py.typed`, `resources/`, `types/`, and `lib/` (custom code, never written by the generator).
  - Hatchling build; wheel contains `src/<package_name>`.
- **Tooling.** `options.use_uv` forces uv on or off. Without it, the edition decides: Rye under
  `python.2025-10-08`, uv from `python.2025-11-20` ([F3](f03-editions.md),
  [Python docs](https://www.stainless.com/docs/sdks/python/)).
- **Idioms.**
  - `Client()` and `AsyncClient()`, with identical method sets; `client.with_options(...)` returns a
    configured copy.
  - Request params are `TypedDict`s; responses are Pydantic models with `to_dict()` and `to_json()`.
  - Enums are `Literal` types, not `Enum` classes, so new server values do not break old clients
    ([Python docs](https://www.stainless.com/docs/sdks/python/)).
  - Omitted arguments use the `NOT_GIVEN` / `omit` sentinels; `None` sends an explicit null.
- **Connection limits.** `client_settings.python.default_http_limits.{max_connections,
  max_keepalive_connections, keepalive_expiry}` set the httpx connection-pool defaults.
- **Licence classifier.** `settings.python.license_classifier` sets the PyPI trove classifier written to
  `pyproject.toml`.
- **README.** `readme.example_requests.python.raw_streaming_response` is the Python-only example for `.with_streaming_response` ([F34](f34-readme-and-repo-scaffolding.md)), else the `raw_response` slot's call. UNCONFIRMED, by analogy with `raw/01-config-schema.md:115`: its leaf keys (`type`, `endpoint`, `params`, `assign_to`, `response_property`), key-by-key inheritance from `default` with `params` replaced whole (D38), and that only the streaming example reads it.
- **Extras names.** `options.websockets_extra_name` and `options.standardwebhooks_extra_name` name the
  optional extras. The extra's name is public surface (`pip install pkg[name]`).

**Runtime features in Python**

| Feature | How it surfaces |
|---|---|
| [F10](f10-client-and-environments.md) Client and environments | Keyword arguments to `Client(...)`; `environment="sandbox"`; `base_url` and `<PREFIX>_BASE_URL` |
| [F11](f11-authentication.md) Authentication | `api_key=` and friends, read from environment variables; OAuth token cached on the client |
| [F12](f12-retries-timeouts-idempotency.md) Retries, timeouts, idempotency | `max_retries`, `timeout` (float or `httpx.Timeout`) on client, `with_options` or per call |
| [F13](f13-pagination.md) Pagination | Iterating the page auto-paginates (`for x in client.x.list()`, `async for` on async); `has_next_page()`, `get_next_page()` |
| [F14](f14-streaming-and-websockets.md) Streaming and WebSockets | `stream=True` returns `Stream` / `AsyncStream`; separate streaming methods where the endpoint always streams |
| [F15](f15-file-uploads.md) Uploads | `bytes`, `PathLike`, file objects, or `(filename, contents, media_type)` tuples |
| [F16](f16-errors.md) Errors | `APIError` → `APIConnectionError` (`APITimeoutError`) and `APIStatusError` with per-status subclasses incl. `ConflictError` |
| [F17](f17-webhooks.md) Webhooks | `client.webhooks.unwrap(body, headers)` and a verify-only method, names from config |
| [F18](f18-escape-hatches.md) Escape hatches | `.with_raw_response`, `.with_streaming_response`, `client.get/post(..., cast_to=)`, `extra_headers`/`extra_query`/`extra_body`, `http_client=`, `<PREFIX>_LOG` |
| [F19](f19-serialisation-and-presence.md) Serialisation | `model_fields_set` distinguishes null from missing; unknown fields in `model_extra` |

**Stainless behaviour honoured**
- `package_name` (required) is the import name; `project_name` is the distribution name and defaults to
  `package_name` ([config reference](https://www.stainless.com/docs/reference/config/)).
- `options.use_uv`, `options.python_version_range`, `options.websockets_extra_name`,
  `options.standardwebhooks_extra_name` as above ([Python docs](https://www.stainless.com/docs/sdks/python/)).
- `client_settings.python.default_http_limits` and `settings.python.license_classifier` come from the
  [config reference](https://www.stainless.com/docs/reference/config/).
- PyPI publishing (`publish.pypi` and its sub-keys, including the OIDC requirement for uv and
  `python.2025-11-20`) is owned by [F39](f39-publishing.md).
- References: [Python target](../03-stainless-reference/targets/python.md),
  [config reference](../03-stainless-reference/config-reference.md),
  [key mapping — targets](../04-migration/key-mapping-targets.md).
- `options.use_eager_iterables` generates an eager iterable type so that Pydantic validates list
  items up front. It appears only in the [machine schema](https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json), so its exact effect is **UNCONFIRMED**;
  stainlex accepts it and implements that description.

**Known divergences** — none recorded for Python in the [F20 divergence table](f20-target-contract.md).

**Out of scope**
- Customer-specific additions seen in openai-python (a custom HTTP stack, cloud-provider clients).
  They are custom code, not generator features ([raw 06](../99-method/raw/06-spec-targets-workflow-research.md)).
- Strict response validation; whether Stainless offered it in Python is **UNCONFIRMED**.

**Evidence**
- https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (Stainless's machine config schema, Wayback capture of 2026-05-17), retrieved 2026-10-28.
- https://www.stainless.com/docs/sdks/python/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/editions/, retrieved 2026-10-28.
- https://github.com/lithic-com/lithic-python, retrieved 2026-10-28.
- https://github.com/anthropics/anthropic-sdk-python, retrieved 2026-10-28.
- https://github.com/openai/openai-python (customised; used only for idioms), retrieved 2026-10-28.
- Notes: [raw 06 §3](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 02 §2](../99-method/raw/02-sdk-runtime-and-targets.md).

**Acceptance**
1. The generated SDK passes the [F20](f20-target-contract.md) conformance suite with both the sync and
   the async client, on the lowest and highest Python version in its declared range, and with Pydantic
   v1 and v2.
2. **Public-surface parity, structural checklist** against the pinned anthropic-sdk-python v0.90.0,
   isaacus-python and OneBusAway python-sdk (retargeted from lithic-python, pinned for its surface only; task 432):
   the same `src/<pkg>/` module names; `Client` and `AsyncClient` reading `<PREFIX>_API_KEY`; the same
   exception class names; iteration auto-paging; `.with_raw_response` and `.with_streaming_response`;
   `with_options` and the `extra_*` keyword arguments.
3. The output-parity check ([output parity](../04-migration/output-parity.md)) passes against the last
   Stainless build of a migrated Python SDK.
4. With no `edition` and no `use_uv`, the repo scripts use Rye; with `edition: python.2025-11-20` they
   use uv.
5. `pyright` and `mypy` report no errors on the generated package.

**Note, 2026-12-23 (M18 task 1350, H-17 (a), H-18 (a)).** `build` now runs these checks itself, and then `pytest`
against the bundled mock server (design 3 §9.2). They run in a uv venv in the user cache directory. The venv is
created on the minor of the SDK's `.python-version` and holds every package of the SDK's `requirements-dev.lock`, less
pyright, `nodeenv`, ruff and `importlib-metadata` with `zipp`, plus the SDK's dependencies with the `aiohttp` extra.
It is keyed by the hash of `pyproject.toml`, the lock and
`.python-version`. The SDK's `src` is linked into the venv with a `.pth` file under a lock, as hatchling's editable
install links it. pyright is the pinned npm package (`STAINLEX_TOOLCHAIN_PYRIGHT`, else `pyright@1.1.399` installed
into the cache), never a pyright on `PATH`.

The first build installs online; `--offline` uses only the cache. A missing uv is a `Toolchain/NotFound` Warning, and
a failed online install a `Toolchain/EnvironmentUnavailable` Warning: in both cases the SDK is written, not checked.
The lock pins pydantic 2.12.5, so an online install no longer resolves the pydantic past 2.12.5 that made pyright
report the two B4 `model_dump` override errors.

**Note, 2026-12-23 (M18 task 1353, H-20 (a)).** The SDK ships `requirements-dev.lock` in its form's shape (reference
SDKs v3, U-16):
- **Rye form:** lumaai-python's (`requirements-dev.lock:1-12@6360134a`). The header is Rye's, then `-e file:.`, then
  one CPython 3.9 Linux resolution with every extra. Each package is followed by one `# via` line per dependant.
- **uv form:** A's export (`requirements-dev.lock:1-3@40155da`). The header is uv's, then `-e .`, then one universal
  resolution from 3.9. It pins the `aiohttp` extra's closure in A's line form (fix round 1); A's own lock leaves the
  extra out, because its `uv export` runs without `--all-extras`. UNCONFIRMED against a uv-form SDK that pins an
  extra. Each version that holds for some Pythons only carries its marker, and several
  dependants go in a `# via` block.

Both tables were resolved once by uv from the generated `pyproject.toml`'s dependencies and dev dependencies. The
offline wheelhouse's pins were the constraints, plus A's pins for the five packages the wheelhouse lacks. The tables
are constants, never resolved at build time (P3).

UNCONFIRMED: an SDK whose `python_version_range` starts above 3.9 gets the same 3.9 Rye resolution.

**Note, 2026-11-10 (task 311, open list update).** The [observed-output page, section 15](../03-stainless-reference/python-output-observed-v1-2.md)
reads openai-python (surface only, provenance rule applied). It settles part of what was open here:

- **Webhooks.** `webhooks.unwrap(payload, headers, secret=)` and `verify_signature(..., tolerance=300)` are plain methods on a
  lazily built `webhooks` resource. The failure type derives from `ValueError`, and openai-python has no `standardwebhooks`
  extra. The config keys that name the methods, and the extra's presence in a stock SDK, stay **UNCONFIRMED**.
- **WebSockets.** A `connect(model=..., extra_query=, extra_headers=, websocket_connection_options=)` call returns a context
  manager over a connection with `recv`, `recv_bytes`, `send`, `close` and `parse_event`, backed by the `websockets`
  library in a feature-named extra. No evidence for reconnect behaviour or for a path-parameter WebSocket.
- **Environments.** No evidence for named environments in any of four Python references. The `environment="sandbox"`
  argument in the table above rests on the config docs alone.
**Dated updates of 2026-11-10** (settled from the observed output; the skeleton's own wording, ruling ON-27), in their own page: [F22 notes](f22-python-notes.md).

## Update, 2026-11-13: M5 evidence (task 400)

Source: [Python output observed, part 3](../03-stainless-reference/python-output-observed-v1-3.md). lithic-python
v0.130.0 (`a345491`, 2026-08-03, bannered, pre-stlc) is now pinned as a surface-only fixture. This updates
UNCONFIRMED item 3 above. Environments now have one observed instance. Webhooks have two, which disagree on
verification. WebSockets still have one.

**Task 407 builds:**
- `_models.py` and `_response.py` as planned.
- The `_streaming.py` template, made of two parts:
  - The stock loop. L and O are identical here (clause (a)), and neither has an event dispatch.
  - The `on_event` slot, written to the F14 contract.
  Whether A's dispatch is codegen is **UNCONFIRMED**, because the cache has no history. Nothing is recorded as codegen.
- `_decoders/jsonl.py`. Its names are admitted by rule (c), and its body is written fresh to F14.

**Task 411** writes environments from L's shape (part 3 §1):
- a module-level `ENVIRONMENTS` map, exported from the package;
- a `Literal`-typed `environment=` argument before `base_url`;
- the order: `base_url`, then `environment`, then `<PREFIX>_BASE_URL`, then the first entry;
- "Ambiguous URL" and "Unknown environment" `ValueError`s;
- `copy(environment=...)`.

**Task 416 builds:**
- **The webhook surface that L and P share:**
  - `Webhooks` and `AsyncWebhooks`, with plain `def` methods;
  - `unwrap(payload, headers, *, secret=None)` and `verify_signature(...)`;
  - the `webhook_secret` option, read from `<PREFIX>_WEBHOOK_SECRET`;
  - the three `webhook-*` headers through `get_required_header`;
  - a `ValueError` when no secret is set.

  **Open for the controller:** the two instances verify differently.
  - L delegates to `standardwebhooks` behind a `webhooks` extra, with no `tolerance` argument and an untyped `unwrap`.
  - P checks the HMAC by hand with `tolerance=300`, has no extra and returns a typed `unwrap`.

  The plan's line for 416 names P's shape. The documented `standardwebhooks_extra_name` key matches L's.
- **The WebSocket `connect(...)` manager and connection**, from P's single bannered instance (part 2 §15.3). The extra
  name comes from `websockets_extra_name`. Its default when the key is unset is **UNCONFIRMED**.

**Stays "phase 3, re-check on new evidence":**
- the config that chooses library delegation or a hand-written check;
- the default name of the webhooks extra and of the WebSocket extra;
- whether `unwrap`/`verify_signature` are fixed output or come from method config;
- WebSocket reconnect, ping or backoff, and naming for spec-generated or multiple WebSocket methods;
- `{var}` server variables and per-environment variables;
- the shape of OAuth client credentials. Neither L nor P has it, and task 414 writes to the F11 contract;
- who wrote A's `_streaming.py` dispatch and `_decoders/jsonl.py`.

---

**Depends on:** [F3](f03-editions.md), [F10](f10-client-and-environments.md),
[F11](f11-authentication.md), [F12](f12-retries-timeouts-idempotency.md), [F13](f13-pagination.md),
[F14](f14-streaming-and-websockets.md), [F15](f15-file-uploads.md), [F16](f16-errors.md),
[F17](f17-webhooks.md), [F18](f18-escape-hatches.md), [F19](f19-serialisation-and-presence.md),
[F20](f20-target-contract.md), [F34](f34-readme-and-repo-scaffolding.md),
[F35](f35-tests-and-mock-server.md)
**Applies:** [P1, P2, P4, P7, P9](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**Update 2026-11-13 (controller).** The "open for the controller" point above is settled by [ON-49](../06-decisions/overnight-decisions-2026-11-11.md): task 416 follows lithic-python 0.130.0 (`standardwebhooks` behind the extra, no `tolerance`, untyped `unwrap`, `parse`/`parse_unsafe`), and an unset `standardwebhooks_extra_name` is an `Unsupported/NotYetWritten` refusal owned by phase 3, per ON-49's 2026-11-14 correction (it was first written as `Config/NotYetHonoured`; WebSockets are refused whole, see [the webhooks notes](f22-python-webhooks.md)).

**Update 2026-11-13 (task 405).** The runtime core now ships `_types`, `_compat`, `_qs`, `_files` and the `_utils`
package, written fresh to O (`b90fe1f`). `Querystring` defaults to `repeat` and `brackets`, and implements all four
array formats. `deepcopy_with_paths` is written to O's shape and wired to no option. Each file's evidence and
admission clause are in `pythonRuntimeProvenance` (`packages/targets/python/src/constants/python-runtime-provenance.constant.ts`),
not in the shipped files (ON-53). The diff table is in
[part 3](../03-stainless-reference/python-output-observed-v1-3.md). The runtime now imports `typing-extensions`, `anyio`
and `sniffio`, so `pyproject.toml` declares O's ranges for them.

**Update 2026-11-13 (task 405, ON-56).** Docstrings and comments in the shipped runtime files are a permitted class
of divergence. stainlex writes them fresh (G20) and adds no provenance to them (ON-53), so none needs its own row in
the table above. Caller-visible text stays as the reference has it, which is what ON-27 keeps verbatim: exception and
error messages, warning text, and the sentinel docstrings already ruled on. Every `timeout` argument also changed. The
runtime's `make_request_options`, the generated resource methods and the generated client constructor now take O's
`float | httpx.Timeout | None | NotGiven` (`O _base_client.py:1957`, `O resources/agencies_with_coverage.py:50`,
`O _client.py:123@b90fe1f`), so `timeout=5.0` type-checks.

**Update 2026-11-13 (task 406).** The runtime core now ships the base client, written fresh to O (`b90fe1f`): the
retries, the platform and retry headers, request building, the page bases and `AsyncPaginator`, the sync and async
httpx clients, `DefaultAioHttpClient`, and the idempotency slot, `None` by default. `_models.py` gains the request
options the base client needs. The stream, raw-response, cast-override and response-class paths need `_response.py`
and `_streaming.py`, so they wait for task 407. Until then a response is parsed as JSON into the model, with no
nested construction. `pyproject.toml` now declares `distro` and the `aiohttp` extra, `_constants.py` declares the
connection limits, and the generated client passes `_strict_response_validation`, `False` by default. The details
read alongside are in [part 3](../03-stainless-reference/python-output-observed-v1-3.md).

**Update 2026-11-13 (task 412).** `pagination.py` is generated output (bannered like the other generated modules, no stainlex
provenance, docstrings and comments written fresh under ON-56) and exists only in an SDK with a scheme. The rules, the refusals and
the evidence are in [F13](f13-pagination.md). The `_resource.py` template gains `self._get_api_list = client.get_api_list`
(`O _resource.py:24@b90fe1f`), which a list method calls. Until task 407 builds a page's items as their model, the
`cursor_id` page cannot read an id from the dict items the 406 interim leaves; its process test stands in for that step.

**2026-11-13 (M5 task 407): runtime 3.** `_models.py` is now O's whole module, written fresh: models are built
from responses without validation, nested values included, and keep unknown fields under Pydantic v1 and v2;
`EagerIterable` ships unwired, as in O. `_response.py` (the parsed, raw and streamed responses and their wrappers)
and `_streaming.py` ship bannerless, as in I and O, and the base client's stream, raw-response, cast-override and
response-class paths are restored, replacing the interim parser. `_streaming.py`'s event loops are written from
`streaming.on_event` to the F14 contract: the default list writes the stock loop byte for byte. The task 400 check on
A's dispatch stays UNCONFIRMED (no history read), so the slot is contract-written and its provenance UNCONFIRMED, not
recorded as codegen. The error class and messages of the `error` action and of `error_property` are UNCONFIRMED: the
stock loop has none, A raises a status error and openai-python an `APIError`; stainlex raises `APIError` with no
status, taking the message from the error's `message` (a recorded ON-27 divergence). `_decoders/jsonl.py` ships only
when a JSON Lines method is written (clause (c), names only), with `_response.py`'s JSON Lines branch; a blank line is
skipped, per contract 6, where A's decoder would fail on it. On-event rules are not applied to a JSON Lines stream in
Python. Details: [part 3](../03-stainless-reference/python-output-observed-v1-3.md).

**2026-11-14 (M5 task 407, fix round 1).** With 407 on top of 412, a `cursor_id` page's items are built as its model
by `construct_type`, so 412's stand-in fixture in `test_pagination.py` is removed. An empty `event_type` list is now
refused by the config schema (see [F14](f14-streaming-and-websockets.md)), so no target writes a handler with no
condition. With task 410 in, its interim seam is gone: resource modules declare the four response wrappers and the
`with_raw_response`/`with_streaming_response` properties, and streaming methods are no longer refused by the scope
check. A JSON Lines method is still refused by the resource writer (`resource-stream-parts.service.ts`), so
`_decoders/jsonl.py` ships in no real build yet (lifted by task 437, [status notes](f22-python-status.md)).

**Update 2026-11-14 (task 411).** The generated client writes both classes from one renderer: the sync class and
`AsyncX`, each with `copy` and `with_options = copy`, the `X-Stainless-Async` header (`"false"` or `async:<library>`),
`Client` and `AsyncClient` aliases, and the observed missing-credential message (`I _client.py:73-80@12b6674`).
- **Base URL.** `<PREFIX>_BASE_URL` is read when `base_url` is not given, the prefix being the model's
  `environmentVariablePrefix` (`I _client.py:84@12b6674`, `L _client.py:187@a345491`; O's `ONEBUSAWAY_SDK_BASE_URL` is the
  part 1 UNCONFIRMED item 9). One environment writes the observed single-environment shape (the URL as a literal).
  Two or more write lithic-python's: the `ENVIRONMENTS` map, the `environment` literal and the four-step resolution
  (`L _client.py:129-209@a345491`). That one environment writes no map is inferred from I and O having neither, and is
  UNCONFIRMED as a rule. Server variables stay refused.
- **`qs`** writes both `array_format` and `nested_format` from `query_settings` (comma and brackets when unset).
  `I _client.py:140@12b6674` writes only `array_format="comma"`, which is the same behaviour, since the runtime's
  `nested_format` default is `brackets`.
- **Constants.** The timeout is written as `timeout=60` (O), so the read-timeout header says `60`. The three
  `client_settings.python.default_http_limits` keys are now honoured: each limit set replaces its stock value
  (100 and 20), and `keepalive_expiry`, which I and O do not write, appears only when set (its Python spelling is UNCONFIRMED).
- **Package root.** Re-exports `AsyncX`, `AsyncClient`, `Timeout`, `Transport`, `ProxiesTypes`, `RequestOptions`, the
  three constants, the three default httpx clients, `types`, the lazy `resources`, and the `__module__` rewrite
  (`O __init__.py@b90fe1f`, `I __init__.py:81-91@12b6674`); `ENVIRONMENTS` only with two or more environments.
- **Wrappers (rebased on 407).** Each client class has `with_raw_response` and `with_streaming_response`, and the four
  wrapper classes behind them (`<Client>WithRawResponse`, `<Client>WithStreamedResponse`, async twins), each giving a
  resource's wrapper (`I _client.py:128-135,439-583@12b6674`). The package root also re-exports `Stream`, `AsyncStream`,
  `APIResponse`, `AsyncAPIResponse` and `APIResponseValidationError` (`I __init__.py:8,11,27,62-63@12b6674`).
- **Not yet.** `<PREFIX>_CUSTOM_HEADERS` and `<PREFIX>_LOG` (task 415). `_exceptions.py` stays a template: it has
  nothing that varies but the client's name.

**Update 2026-11-14 (task 414).** The generated client writes authentication to the F11 contract. Evidence letters: I =
isaacus-python `@12b6674`, A = anthropic-sdk-python `@40155da`, O = OneBusAway python-sdk `@b90fe1f`.
- **Credentials.** Any credential option of a bearer, basic, header API key, query API key or OAuth2 scheme is written,
  required or `nullable`. A required one raises the package's error at construction (`I _client.py:73-80`); a nullable
  one is `str | None`, read from its variable and left `None` (`A _client.py:55-56,92-98`). One bearer scheme with a
  required token keeps I's two-line `auth_headers` (`I _client.py:143-146`). Otherwise each header scheme is a helper
  property returning `{}` while a credential of it is unset, merged by `auth_headers` (`A _client.py:157-172`). The
  helper is named after its scheme, `_bearer_auth` for `BearerAuth` (agrees with A's two helpers, but A's scheme names are
  not cached: UNCONFIRMED). The scheme keyword replaces `Bearer` and `Basic`.
- **Query key.** The `default_query` override puts the key before the caller's own query (`O _client.py:378-386`), and
  leaves it out while a nullable key is unset. O's `_get_api_key_query_param` hook (`O _client.py:439`) is not written:
  nothing in the runtime calls it.
- **Basic.** `Basic base64(username:password)`, unencoded under `disable_base64`, nothing while either part is unset. No
  Python SDK shows it (UNCONFIRMED); it follows the F11 contract in the helper shape.
- **`_validate_headers`.** Written when every credential is nullable, with no per-endpoint security and at least one
  header-writing scheme, an OAuth2 token's `Authorization` included (the token is added before the check, so a client
  given only `client_id` and `client_secret` passes). A's three conditions fold into two, with its message verbatim,
  including the quotation marks it carries (`A _client.py:185-198`). Its option and header lists generalise A's
  two-credential wording, and a set query key also passes: both UNCONFIRMED.
- **Per-endpoint security (edition 2026-01-30, F11 contract 5).** No admitted Python source shows it, so the shape is
  private (UNCONFIRMED). Each resource method passes its alternatives as the call's `security` option
  (`make_request_options(security=[{...}, ...])`; `{}` alone for an operation with no security), a private field of
  `FinalRequestOptions` and `RequestOptions` that the runtime files carry as a recorded delta. `_prepare_options`, the
  hook the base client runs once per attempt (`I _base_client.py:915,986@12b6674`), leaves out the credentials the first
  satisfiable alternative does not name. `{}` sends none. With no alternative met, the client raises its error before
  sending. A request with no `security` (a custom `client.get`, a next-page URL) sends every credential set, as contract
  4 has it. openai-python 2.53.0 shows the option (`P _models.py:933,949`, `_types.py:128`, `_base_client.py:2095,2122-2123@5e36cd3`) with
  a per-scheme boolean dict value, so the alternatives value stays private (UNCONFIRMED). An earlier version of this task matched the endpoint from the method and URL;
  it was replaced because an id equal to a literal sibling, an absolute URL and an overlap of equal specificity chose the
  wrong endpoint.
- **OAuth2 client credentials (contract 6).** `runtime/oauth/_oauth.py`, shipped with the banner and only with a
  `tokenUrl`, holds `OAuthTokens` and `AsyncOAuthTokens`: lazy fetch, one token per sorted scope set, single-flight,
  replaced 30 s before `expires_in` (a non-numeric `expires_in` means no expiry; 30 or less is always stale), a failed
  fetch forgotten. The token request is a form `POST` through the client's own pipeline (retries included) with `Basic`
  over the form-encoded pair, and omits the client's other credentials. The token is attached in `_prepare_options`
  unless the caller gave an `Authorization` header. A 401 to a call that sent a token discards it and sends the call
  once more, with the call's remaining retries and the retry count of the rejected attempt, keeping its idempotency key
  (as the TypeScript target does); a second 401 is `AuthenticationError`. The backoff of a replay's own retries
  restarts its schedule (UNCONFIRMED). It is in the manifest under the `contract` clause; the `security` option is a
  recorded delta on the three clause (a) files it touches. Specs: `python-auth.process.spec.ts`.
- **Refused.** A digest scheme, an API key in a cookie, two schemes that write one header, and a credential no option
  supplies. The two-schemes-one-header refusal is a Python gap, not TypeScript parity: TypeScript lifted
  `duplicateAuthHeader` under per-endpoint security (F11 note of 2026-11-13, ON-5), and keeps it only without
  per-endpoint security or for an alternative that needs both schemes. The skeleton's former rules (a required bearer
  token only, one option for one scheme, security equal to every credential) are lifted.
- **Not yet.** (The idempotency header is written since task 415: see the F22 task 415 notes.) The tests build the conformance fixtures with two changes: the
  `auth-oauth` model has no idempotency header, and the `list` and `search` methods of `auth`, which answer arrays the
  skeleton does not write, answer the `Record` model like `retrieve`. So the real `auth` and `auth-oauth` fixtures are
  still refused for Python.

**Update 2026-11-14 (task 416): webhooks written, WebSockets refused.** Task 416 writes one verified webhook-unwrap method
from lithic-python 0.130.0 (ON-49) and refuses every WebSocket method and an unset `standardwebhooks_extra_name` as
`Unsupported/NotYetWritten`, owner phase 3. The detail, citations and UNCONFIRMED choices are on
[Python target, webhooks and WebSockets notes](f22-python-webhooks.md).

**Task 415 notes** (headers, idempotency, logging and JSON Lines `on_event`, in their own page): [F22 status notes](f22-python-status.md).
**Task 420 notes** (scripts, the CI file and their open items, in their own page): [F22 scripts notes](f22-python-scripts.md).
**Task 435 notes** (client options, default headers and request defaults, in their own page): [F22 client-core notes](f22-python-client-core.md).
**Task 428 notes** (the structural checklist, F22 acceptance 2, and the refusals the pinned configs meet, in their own page): [F22 surface notes](f22-python-surface.md), and task 481's in [part 2](f22-python-surface-2.md).
**Task 432 notes** (F22 after the M5a build: the defaults, the query default, the `Resource` suffix, Steady, mypy, the `Python/*` codes, the model and params docstrings, the re-owned items and the floor, then follow-ups 432-M and 432-C, in their own page): [F22 after M5a](f22-python-m5a.md).
**Task 520-P note** (2026-12-05): the Python writer is `releaseState` shipped, so `stainlex build`, `lint`, `watch` and the action write it. Go stays preview until task 472; see [Task 520](../07-implementation/phase-2/m5-typescript-plan-v1.md).
**Task 427 notes** (the type-check gate, F22 acceptance 5; 2026-12-05: met on `p2-427-gate` after the nox seed, 70 of 70 gate cases with 0 pyright and 0 mypy errors on both Pythons): [F22 type-check notes](f22-python-typecheck.md).
**Task 520-P-init note** (2026-12-05): a camelCase body field is cased and sent under its wire name through `PropertyInfo(alias=...)` (O's query rule composed with the body's `maybe_transform`, UNCONFIRMED; a multipart file field casing renames stays refused, since `extract_files` names the part by its Python key), and a map response of a plain scalar is a `Dict[str, <scalar>]` alias (H's map alias composed with the scalar annotation, UNCONFIRMED). Still refused for want of a pin, owner F22: an integer positional path parameter, a `$shared` params twin, an alias on a formatted value and a path parameter named like a body field; see the [F9](f09-config-bootstrap.md) note of the same date.
**M18 Python lane notes** (2026-12-23, task 1320): a path parameter the spec types `integer`, `number` or `boolean` is written `int`, `float` or `bool`, positional or keyword, filled through `path_template` like a string one (seen: gcore-python `a64efa11`, `src/gcore/resources/fastedge/apps/apps.py:375-377,400-401`, `app_id: int`, no empty-value guard). The `if not x: raise ValueError(...)` guard stays for a `str` path parameter only (H-14 (a): `0` is a value), so `test_path_params_<m>` empties only those. A path parameter that is no scalar is still refused (`methodRows.positionalParameter`, `pathParameterType`; no evidence survey recorded). Task 1321: a response field of a pagination scheme with no `x-stainless-pagination-property` purpose is a plain `Optional[T] = None` field of the page, in config order (seen: honcho-python-core `9be4f056`, `pagination.py:13-37`, `total` and `size`; [F13](f13-pagination.md)). Task 1322: a renamed params field of a date or date-time writes one `PropertyInfo(alias="shipDate", format="iso8601")` (seen: cloudflare-python `528eb8e8`, `types/radar/annotation_list_params.py:59,77`, `PropertyInfo(alias="dateEnd", format="iso8601")`); a renamed field of a union with a discriminator is still refused (`typeRows.aliasOnDiscriminatedUnion`, no survey recorded). Task 1323: a path parameter and a body field of one Python name are both renamed, the path argument `path_<name>` (its guard and placeholder too) and the body keyword `body_<name>`, declared in the params type as `Annotated[str, PropertyInfo(alias="<name>")]` so the wire name is kept (seen: keycard-python `522d6766`, `resources/zones/secrets.py:50,57,88-89,92,100`, `types/zones/secret_create_params.py:30`; cloudflare-python `528eb8e8`, `resources/resource_sharing/recipients.py:55-56,94-95,100-101,106`; maintainer ruling over H-15 (a), which renamed the path parameter only). A clash with a query parameter, or between two parameters of one location, is still refused (`methodRows.parameterNameTaken`; no pinned SDK shows it, no survey recorded). The conformance runner's neutral arguments are keyed by wire name, so it cannot pass the path and the body value of one wire name apart; the Petstore process spec asserts both through the written SDK. Task 1324: a JSON body sent whole that is a map or an array, which the SDK model moves into the params object beside a keyword path parameter, is the keyword argument `body` after the keyword path parameters, typed from its schema; the params type declares `body: Required[...]` documented by the body schema's description; the call sends `maybe_transform(body, <params type>)` for a map and `maybe_transform(body, <annotation>)` for an array (seen: honcho-python-core `9be4f056`, `resources/workspaces/sessions/peers.py:112-153,201-238`, `types/workspaces/sessions/peer_add_params.py:13-17`, `peer_remove_params.py:13-17`). Keyword path parameters now come first among the keyword arguments and params fields, in spec order, which H's spec gives in path order (UNCONFIRMED otherwise; same pin, `peers.py:289-294`, `peer_set_config_params.py:12-15`). An optional map or array body is written the same with `| Omit = omit` (UNCONFIRMED: H's are required). Still refused (`methodRows.bodySentWhole`): a positional whole body (no keyword path or header parameter beside it; no pinned Python SDK has one) and a body of another type. A nullable model body (`anyOf: [Model, null]`) is spread into the model's fields, as H spreads it (`resources/workspaces/workspaces.py:135-183`, `types/workspace_list_params.py:11-18`, `types/workspaces/sessions/message_list_params.py:11-24`): since the task 1324 follow-up (maintainer ruling) the SDK model reads such a body as the model, for every target ([F19](f19-serialisation-and-presence.md)); the five Honcho refusals it caused are gone. H also documents positional path arguments in `Args:` (`peers.py:131-133`), which the writer does not (UNCONFIRMED since task 432-M); not changed here. Task 1326: an `offset` pagination scheme is written as gcore-python writes `SyncOffsetPage`/`AsyncOffsetPage` (seen: gcore-python `a64efa11`, `src/gcore/pagination.py:91-144`; the generated page equals those lines for a scheme with `results` and a required `count`): the request's offset (0 when absent, `ValueError` when not an `int`) plus the items received, requested while below the total count field; an empty page ends the list through the base page's `has_next_page`. A total field that may be missing stops the list only when present and reached (UNCONFIRMED: GP's is required). An offset scheme without a total count field, with `offset_count_start_field`, or sent in the body stays refused ([F13](f13-pagination.md) update of 2026-12-23). The Spotify fixture now builds Python with no refusal. Task 1327: the params twin of a `$shared` model is written to `types/shared_params/<module>.py` under the model's own name (a `TypedDict` named like the model in `types/shared/`), re-exported from `types/shared_params/__init__.py` alone (no `from __future__` line; `types/__init__.py` re-exports `.shared` only) and imported from `shared_params` relative to the importing package (seen: knock-python `bed392ec`, `types/shared_params/__init__.py:3`, `shared_params/condition.py:11`, `shared/condition.py:11`, `user_set_preferences_params.py:9`, `recipients/preference_set_channel_setting_param.py:8`, `types/__init__.py:7`). A module that would import the model and its twin together (both named as the model) is refused (`typeRows.importedNameClash`; no pin shows how Stainless tells them apart, UNCONFIRMED); a resource module, whose methods are written one by one, is checked at inspect over all its written methods' imports together, so the build refuses the resource rather than failing when it writes the file (controller ruling, task 1327 follow-up). Task 1329: a model's fields are written as Stainless sorts a schema's properties: required first, then optional, each group `id` first and then alphabetically by wire name (seen: honcho-python-core `9be4f056`, `types/deriver_status.py:10-40`, `types/workspace.py:11-18`, `types/workspaces/sessions/message.py:11-26`, against the spec order of `test/fixtures/openapi/honcho/openapi.json`); the inline objects of models and responses too. `settings.sort_schema_properties: false` keeps spec order within each group (seen: isaacus-python `12b6674c`, whose config sets it, `types/embedding_response.py:10-17`); the key is honoured and in the key mapping. Under `false` a params class (a method's, a params twin's and their nested classes) and the method's keyword arguments keep spec order too, within the same groups (keyword path parameters, required, optional, query before body), as I keeps them (`I resources/rerankings.py:47-56`, `types/reranking_create_params.py:13-65`; maintainer ruling, task 1324 follow-up); keeping the groups is UNCONFIRMED, I's spec lists its required fields first. By default they stay sorted by Python name. Fields are keyword arguments of the model, so the new order breaks no caller: it is not a breaking change. Task 1382: `pagination.py` is written by one `IPythonPageKindWriter` per kind (no output change). Task 1383: a `cursor_url` scheme is written as spotted-py writes `SyncCursorURLPage`/`AsyncCursorURLPage` (seen: spotted-py `b51a3cc6`, `src/spotted/pagination.py:15-52`; the generated page equals those lines): `next: Optional[str] = None` and `PageInfo(url=httpx.URL(url))`, `None` when the URL is `None`. A URL read from the `Link` header is set by a `build` classmethod in TP's form (`modern-treasury-python` `2ea32535`, `pagination.py:14,43-52`) from `response.links.get("next", {}).get("url")` (UNCONFIRMED, PG-1: no Python pin reads `Link`; [F13](f13-pagination.md) update of 2026-12-23). The base client lays the next URL's query over the call's (A `_base_client.py:200-216@40155da`), a recorded divergence from F13 contract 2 in `f13-cursor-url-query-authoritative` and `f13-acceptance-3`. Any other header field stays refused until task 1386. Task 1384: a `page_number` scheme is written in three forms (seen: llama-parse-py `a1c45653`, `src/llama_cloud/pagination.py:212-234`, with a current page field, the total stop only with a total field; gcore-python `a64efa11`, `src/gcore/pagination.py:315-329`, with neither field, the request page plus one until an empty page; the request page with a total is composed of the two, UNCONFIRMED, PG-7); the `paginationTotalPageCount` refusal is gone, and a request-read page sent in the body is refused (`paginationPageInBody`). Task 1385: an `offset` scheme with no total count field is written as gcore-python's `OffsetPageCDN` (seen: `a64efa11`, `src/gcore/pagination.py:435-463`, the next offset until an empty page), and one with `offset_count_start_field` as llama-parse-py's `PaginatedJobsHistory` (seen: `a1c45653`, `src/llama_cloud/pagination.py:26-55`); a start field with no total is composed (UNCONFIRMED). An offset sent in the body stays refused. Task 1386: a top-level-array response and a header field are set by a `build` classmethod in GP's and TP's form (seen: gcore-python `a64efa11`, `src/gcore/pagination.py:400-406`; modern-treasury-python `2ea32535`, `src/modern_treasury/pagination.py:43-52`), an integer header through `maybe_coerce_integer`, a boolean through `maybe_coerce_boolean` (UNCONFIRMED, U-23); the two causes are gone from `paginationField`. Task 1387: a pagination field nested in a holder is written with one model per holder, `<Page><Holder>`, generic in the item when it holds the items, read through `is not None` at each level (seen: cloudflare-python `528eb8e8`, `src/cloudflare/pagination.py:41-69,135-163,189-218`; gcore-python `a64efa11`, `src/gcore/pagination.py:497-531`); a holder named as another name `pagination.py` binds is refused, and a camelCase items or holder wire name is aliased (UNCONFIRMED; [F13](f13-pagination.md) update of 2026-12-23, review fix round). Task 1388: `continue_on_empty_items` writes `has_next_page` as `self.next_page_info() is not None` (seen: modern-treasury-python `2ea32535`, `src/modern_treasury/pagination.py:31-33`; key UNCONFIRMED, PG-3), after a `has_next_page` field that is `False` when the scheme has one (UNCONFIRMED, as TypeScript); a scheme `description` is accepted and not written (PG-5); a `max_per_page` response field is a plain field (PG-6); a previous cursor in the body is sent as `PageInfo(json=...)` and read back from the JSON body (UNCONFIRMED, PG-4); the forward body cursor is seen (metronome-python `baf83a03`, `src/metronome/pagination.py:97`). No pagination option is refused for Python any more.
**M18 gate blocker notes** (2026-12-24, ruling R51, task 1430): a client whose root security holds an empty alternative (`{}`, Honcho's `[{HTTPBearer: []}, {}]`) writes no `_validate_headers` (an operation's own `{}` does not turn it off, ruling R55), and its generated test client still sets the credential the other alternative names (`api_key = "My API Key"`), as H does (seen: honcho-python-core `9be4f056`, `tests/conftest.py:48,57`; `src/honcho_core/_client.py` has no `_validate_headers`). An empty alternative never counts as met when the SDK model picks the test credentials (`IClientModel.isAuthenticationOptional`, `SecurityRequirementService.resolveTestClientSecurity`), for every target. Task 1432: an optional header parameter that is a plain string (no format) or a string enum, not nullable, is a keyword argument `name: str | Omit = omit` merged into `extra_headers` as `**strip_not_given({"<header>": name})` ahead of the caller's own headers, and a method whose only params fields are such headers and keyword path parameters writes no params module (Petstore `pets.delete`, header `api_key`). No pinned Python SDK sends a scalar header ([Python observed, part 5](../03-stainless-reference/python-output-observed-v1-5.md) §2), so the form is A's list merge with the value itself (A `resources/models.py:76-79@40155da`; UNCONFIRMED, U-51). The argument takes the header's own name, which must be a Python identifier; a required, nullable or non-string scalar header, and one whose name Python would rename (`x-trace-id`), stay refused as `a header parameter`. This supersedes the scalar-header half of the D116 `open_in_later_phase` entry above for the plain optional string. Task 1433: a raw (binary or text) body kept positional beside query parameters is written: the positional `FileContent` argument after the path arguments, sent as `content=read_file_content(<body>)` (awaited `async_read_file_content` in the async twin) with the spec's `Content-Type`, and the query fields as `query=maybe_transform({...}, <Params>)` in `make_request_options`, the params type holding the query fields alone (Petstore `pets.upload_image`, an `application/octet-stream` body beside `additionalMetadata`). No pinned Python SDK sends a raw `content=` body at all, so the raw form already written is composed with O's query form (O `resources/arrival_and_departure.py:78-97@b90fe1f`; UNCONFIRMED, U-52). A JSON body kept positional (an array body sent whole with no path or header field beside it, such as Petstore `users.create_with_list` and the conformance fixture `parameters`' `pets.create_batch`) was written without its body; since task 1433 any such body other than an array is refused (`methodRows.bodySentWhole`). Task 1435 (ruling R54): an array body sent whole with no path or header field beside it, which the SDK model keeps positional (T40-c), is a keyword argument named by `body_param_name` (`users: Iterable[UserParam] | Omit = omit` when the body is optional), sent as `body=maybe_transform(users, Iterable[UserParam])` by its own annotation, with no params module. That is H's keyword whole-body form (`resources/workspaces/sessions/peers.py:112-153@9be4f05`, task 1324) without its path field; no pinned Python SDK has such a method (UNCONFIRMED, U-53). A nullable array, a map and any other positional JSON body stay refused.
**Task py-adopt note** (2026-12-06, F22 acceptance 3): closed on adopted lumaai-python `6360134a` by **[D109](../06-decisions/decision-log-phase-2.md)** (user, 2026-12-06), on a constructed layout ([F46 note](f46-stainless-migration.md)). Checks 1 and 3 pass. Check 2's 10 rows are accepted by D109 as a measured runtime-version difference, owner a phase 3 re-check; acceptance 3's zero-failure bar is not met without that decision. The rows: the pin (release `1.18.2`, 2025-12-19) has no `content` argument on the client's `post`/`put`/`patch`/`delete` (8 rows) and no `options` on the `Stream` constructors (2 rows), all additive optional keyword arguments; the runtime's cited edition, OneBusAway python-sdk `@b90fe1f` (2026-08), has both. The pinned changelogs date both members after the pin: anthropic-sdk-python 0.76.0 (2026-01-13) "add support for binary request streaming" and 0.84.0 (2026-02-25) "add request options to SSE classes"; isaacus-python (2026-02-04) has `content` only, and every later pin has both. A real adoption of the pinned tree itself still refuses on those 10 rows (`Adoption/PublicSurfaceDrift`). lumaai's `generated`/`next` branches are public ([reference SDKs v2 §4](../03-stainless-reference/reference-sdks-v2.md)); whether the pin lies on them is UNCONFIRMED.

**Status note (2026-12-08, M7 close, [D116](../06-decisions/decision-log-phase-2-close.md)): `built`.** By the user's decision of 2026-12-06 (triage B-3), the writer gaps no pinned Python SDK shows are owned by phase 3, so F22 is `built`. The regenerations surfaced two: an operation's `deprecated: true` writes nothing, and a scalar header parameter is refused (the patch 07 variant, [D119](../06-decisions/decision-log-phase-2-close.md), takes its place). Both are entries under `open_in_later_phase`.
**Note on the D116 criterion** (2026-12-24, M18 task 1432): the `open_in_later_phase` criterion above ("a scalar header parameter is refused") is kept as D116 recorded it. Since task 1432 an optional, non-nullable plain string header named as its own wire name (a Python identifier) is written (UNCONFIRMED, U-51); a required, nullable, renamed or non-string scalar header is still refused. *Update 2026-12-30:* the argument is the header's name in snake_case, so `Idempotency-Key` is written too ([F22 responses](f22-python-responses.md)).

**Update (2026-12-23, M18 task 1368).** Task 1329's field order now lives in the SDK model for every target ([F7](f07-models-and-naming.md) update of that date): the Python writer's own pass is gone and its output is unchanged, except that the generated tests now pass a method's keyword arguments and a nested dict's keys required first, then optional, each alphabetically, as Stainless's tests do (anthropic-sdk-python `0.90.0`, `tests/api_resources/test_messages.py:41-66,95-107`). Keyword arguments are passed by name, so it is not a breaking change.

**Note, 2026-12-24 (M18 net effect).** M18 (Python and Go gaps): the Python lane writes integer path parameters, page, offset and `cursor_url` pagination, whole bodies, map objects, params twins of shared models and `readme_title` (tasks 1320 to 1328), runs its checks in `build` (1350, 1353), and closes the gate blockers: optional security from the root alternative (1430, R55), scalar header parameters (1432, U-51), a raw binary body (1433, U-52) and a positional array body (1435, U-53). See the [M18 proof page](../07-implementation/phase-3/m18-python-go-gaps-proof-v1.md).

**Note, 2026-12-25 (D168).** The phase renumber moves the Studio and language server to phase 4 and gives phase 3 to the CLI, MCP, docs and code-sample features. The 6 open entries in this page's front matter that named `phase 3` now name `phase 4`. No criterion changed.
