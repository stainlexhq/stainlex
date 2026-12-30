---
title: Python target
sources:
  - https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json
  - https://www.stainless.com/docs/sdks/python/
  - https://www.stainless.com/docs/reference/config/
  - https://www.stainless.com/docs/reference/editions/
  - https://www.stainless.com/docs/sdks/configure/client/
  - https://www.stainless.com/docs/sdks/configure/streaming/
  - https://www.stainless.com/docs/sdks/configure/websockets/
  - https://www.stainless.com/docs/reference/diagnostics/
  - https://www.stainless.com/changelog/products/python
  - https://github.com/lithic-com/lithic-python
retrieved: 2026-10-28
---

# Python target

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records what the Stainless `python` target did, so stainlex's
[F22](../../02-spec/f22-python.md) can match it.

**Sources** (all retrieved 2026-10-28):

| Key | URL |
|---|---|
| [PY] | https://www.stainless.com/docs/sdks/python/ |
| [R] | https://www.stainless.com/docs/reference/config/ (Python section, `client_settings.python`, `settings.python`) |
| [SCH] | https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (config JSON schema, Wayback capture of 2026-05-17; the live URL returns HTTP 522), retrieved 2026-10-28 |
| [E] | https://www.stainless.com/docs/reference/editions/ |
| [C] | https://www.stainless.com/docs/sdks/configure/client/ |
| [S] | https://www.stainless.com/docs/sdks/configure/streaming/ |
| [WS] | https://www.stainless.com/docs/sdks/configure/websockets/ |
| [D] | https://www.stainless.com/docs/reference/diagnostics/ |
| [CL] | https://www.stainless.com/changelog/products/python |
| [LP] | https://github.com/lithic-com/lithic-python (README, a Stainless-generated SDK) |
| [raw 02] | [raw evidence 02](../../99-method/raw/02-sdk-runtime-and-targets.md) |

Archive copies are at `https://web.archive.org/web/2026*/<url>`.

---

## Maturity

- **Fully supported** (GA) [PY]. Showcase repos: openai-python, anthropic-sdk-python,
  metronome-python, stagehand-python, composio-base-py [PY].
- Notable changes: uv became the default package manager for new projects on 2025-12-02 (edition
  `python.2025-11-20`); PyPI trusted publishing via OIDC shipped 2026-02-03 [CL].

## Supported runtime versions

- The docs page does not state a minimum Python version [PY]. **UNCONFIRMED** as a generator default.
- Observed in generated SDKs: Python 3.9+ (lithic-python) [LP]; raw 02 saw 3.9–3.10 across customers
  [raw 02].
- `targets.python.options.python_version_range` lets the customer override the supported range [R].
- Dependencies: httpx for HTTP and Pydantic for response models [raw 02], [LP].

## Language-specific API shape

- **Client.** A sync class and an async class (`AsyncX`); options read their environment variable
  (e.g. `LITHIC_API_KEY`); `environment="sandbox"` picks a named environment [LP], [raw 02].
- **Params and responses.** Request params are `TypedDict`s passed as keyword arguments; responses are
  Pydantic models with `to_json()` / `to_dict()` [LP].
- **Enums** are `Literal[...]` types, not `enum.Enum`, so new server values pass through without an SDK
  upgrade [PY].
- **Nullable vs omitted.** Both read as `None`; `model_fields_set` tells them apart. Unknown response
  fields are kept in `model_extra` [LP].
- **Errors.** `APIError` base; `APIConnectionError` (with `APITimeoutError`) and `APIStatusError` with a
  subclass per status (e.g. `NotFoundError`, `RateLimitError`) [LP].
- **Retries and timeouts.** 2 retries by default; default timeout 1 minute; float seconds or an
  `httpx.Timeout`; per-call overrides via `with_options()` [LP].
- **Pagination.** List methods auto-iterate; manual control through `has_next_page()`,
  `next_page_info()`, `get_next_page()` [LP].
- **Streaming.** `stream=True` on the same method, as three `@overload` signatures plus one implementation, in
  both the sync and the async class; the docs show a `.stream(...)` context manager for sync and async iteration
  [S], [raw 02]. Corrected 2026-11-10: this page said "separate streaming methods". The generated code is
  overloads, and the `.stream()` helper seen in anthropic-sdk-python is hand-written
  ([Python output observed, part 2](../python-output-observed-v1-2.md), topic 7).
- **WebSockets** (early access, TypeScript and Python only): `connect()` returns a sync or async context
  manager supporting pull iteration or `@connection.on(...)` handlers with `dispatch_events()`; with
  `event_name_separator` set, nested helpers such as `connection.room.send_message(...)` are generated.
  Needs the `websockets` extra [WS].
- **Raw responses.** `.with_raw_response` (then `.parse()`) and `.with_streaming_response` [LP].
- **Undocumented requests.** `client.get` / `client.post` with `cast_to`; `extra_query`, `extra_body`,
  `extra_headers` on any call [LP].
- **Custom HTTP client.** `http_client=DefaultHttpxClient(...)`; the `[aiohttp]` extra with
  `DefaultAioHttpClient()` for the async client [LP].
- **Connection limits.** `client_settings.python.default_http_limits` (`max_connections`,
  `max_keepalive_connections`, `keepalive_expiry`) sets httpx limits [R].
- **Logging.** `<PREFIX>_LOG=info|debug` [LP].
- **Webhooks.** Verification needs the `[webhooks]` extra (renameable via
  `standardwebhooks_extra_name`) [R], [LP].
- **Platform header.** Python adds `X-Stainless-Async` [C].
- Shared behaviour: [SDK runtime features](../sdk-runtime-features.md).

## Editions

| Edition | Change | Opt-out |
|---|---|---|
| `python.2025-10-08` | Initial edition; used when the target has no `edition` [PY] | — |
| `python.2025-11-20` | Default package manager changes from Rye to uv [PY], [CL] | `options.use_uv: false` |

PyPI OIDC publishing requires uv, so it requires `python.2025-11-20` or later (or `use_uv: true`) [PY].
The top-level `edition` does not cascade into this target [E]. See [editions](../editions.md).

## `targets.python` keys

Source for every row: [R], unless stated.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `targets.python.package_name` | string (required) | — | Import name (`from <package_name> import ...`) |
| `targets.python.project_name` | string | `package_name` [PY] | PyPI distribution name (`pip install <project_name>`) |
| `targets.python.edition` | `python.2025-11-20` \| `python.2025-10-08` \| string | oldest | Target edition |
| `targets.python.readme_title` | string | — | README heading |
| `targets.python.production_repo` | string \| null | — | Linked production repo, optional `#branch` |
| `targets.python.screencast` | string | — | README screencast URL (≤ 10 MB video) |
| `targets.python.skip` | boolean | false | Skip this target |
| `targets.python.keep_files` | string[] | — | Paths codegen must not delete |
| `targets.python.publish.pypi` | boolean \| object (required) | — | Publish to PyPI |
| `targets.python.publish.pypi.auth_method` | `api-token` \| `oidc` | `api-token` | `PYPI_TOKEN` secret or OIDC trusted publishing |
| `targets.python.publish.pypi.release_environment` | string | — | GitHub environment for the publish workflow |
| `targets.python.publish.pypi.package_name` | string | — | Deprecated; use `project_name` (`Python/PyPiPackageNameDeprecated`) [D] |
| `targets.python.publish.github.release_assets` | (string \| {`name`, `path`})[] | — | Extra GitHub Release files |
| `targets.python.publish.release.branch` | string | — | release-please target branch |
| `targets.python.publish.release.prerelease` | boolean | — | Mark releases as pre-releases |
| `targets.python.options.use_uv` | boolean | per edition: false, then true from `python.2025-11-20` | Use uv instead of Rye |
| `targets.python.options.use_eager_iterables` | boolean | — | Schema-only key [SCH]: generate an eager iterable type so Pydantic validates list items up front instead of consuming them lazily |
| `targets.python.options.python_version_range` | string | `>= 3.9` [SCH] | Required Python range for users |
| `targets.python.options.websockets_extra_name` | string | `websockets` [WS] | Name of the pip extra for WebSocket support |
| `targets.python.options.standardwebhooks_extra_name` | string | `webhooks` | Name of the pip extra for Standard Webhooks support |

Related Python-only keys outside `targets` (documented on the [config reference](../config-reference.md)):
`client_settings.python.default_http_limits.*` and `settings.python.license_classifier` (PyPI license
classifier) [R]. Readme examples may add a Python-only `raw_streaming_response` slot [R].

Diagnostics specific to this target include `Python/PackageNameNotAllowed`,
`Python/RequestParamShadowsDefault`, `Python/PublishingWithoutOIDC`, `Python/DuplicateDeclaration`,
`Python/NameNotAllowed` [D]; see the [diagnostics catalogue](../diagnostics-catalogue.md).

## Registry and secrets

- **PyPI, OIDC (recommended).** Add a (pending) trusted publisher on PyPI for the repo with workflow name
  `publish-pypi.yml`, optionally restricted to the environment in `codeflow.release_environment`; set
  `publish.pypi.auth_method: oidc`. Fails with "no access token" under Rye [PY].
- **PyPI, token.** Repository secret `PYPI_TOKEN` [PY].
- **Preview packages.** Successful builds produced hosted installable Python packages [raw 02]; hosted,
  so no stainlex equivalent beyond local artefacts ([P8](../../01-principles/principles.md)).

Publishing mechanics shared by all targets: [repo and release](../repo-and-release.md).

## Stainlex owner

- [F22 Python target](../../02-spec/f22-python.md); WebSockets in [F14](../../02-spec/f14-streaming-and-websockets.md);
  publishing in [F39](../../02-spec/f39-publishing.md).
- Keys: [config reference — targets](../config-reference-targets.md); editions: [editions](../editions.md);
  shared runtime: [SDK runtime features](../sdk-runtime-features.md).

## Open items

- **UNCONFIRMED:** the generator's default minimum Python version; strict response validation in Python
  (raw 02 gap); whether the config comment's example extra name `websocket` (singular) or the guide's
  `websockets` is the real default (guide says `websockets`).
