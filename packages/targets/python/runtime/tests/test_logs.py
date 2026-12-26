"""Logging: `STAINLEX_ENV_PREFIX_LOG` picks the level, and no credential reaches a log line.

A credential is redacted as `***` wherever the client logs it: a call's headers in the request options,
a query key in a logged URL (this client's and httpx's own line), and the cookies a response sets. The
names are the ones the SDK registers, besides the always-sensitive `Authorization` and cookie headers and
the fields that hold a secret in any API, such as `client_secret`, in a header, an address or a body.
"""

from __future__ import annotations

import sys
import json
import time
import logging
from typing import Any, Dict, Iterator
from pathlib import Path

import httpx
import pytest

from _stainlex_pkg._utils import _logs
from _stainlex_pkg._compat import PYDANTIC_V1
from _stainlex_pkg._exceptions import APIStatusError
from _stainlex_pkg._base_client import SyncAPIClient, make_request_options

BASE_URL = "http://localhost:4010"
LOGGER = "_stainlex_pkg._base_client"

# The names, addresses and texts that the four targets' logs are tested with, which the spec that runs these tests
# puts beside them.
CASES: Dict[str, Any] = json.loads((Path(__file__).parent / "log-secrets.json").read_text(encoding="utf-8"))


class _Client(SyncAPIClient):
    @property
    def default_query(self) -> Dict[str, object]:
        return {**super().default_query, "api_key": "secret_q"}

    def _make_status_error(self, err_msg: str, *, body: object, response: httpx.Response) -> APIStatusError:
        return APIStatusError(err_msg, response=response, body=body)


@pytest.fixture(autouse=True)
def _registered_names() -> Iterator[None]:
    names = (set(_logs.REDACTED_HEADER_NAMES), set(_logs.REDACTED_QUERY_NAMES))
    _logs.register_credential_names(headers=["X-Api-Key", CASES["ownHeaderName"]], queries=["api_key"])
    _logs.setup_logging()
    yield
    _logs.REDACTED_HEADER_NAMES.clear()
    _logs.REDACTED_HEADER_NAMES.update(names[0])
    _logs.REDACTED_QUERY_NAMES.clear()
    _logs.REDACTED_QUERY_NAMES.update(names[1])


def _client(status: int = 200, max_retries: int = 0) -> _Client:
    answer = httpx.Response(status, json={}, headers={"Set-Cookie": "session=cookie_v", "Retry-After-Ms": "1"})
    return _Client(
        version="1",
        base_url=BASE_URL,
        max_retries=max_retries,
        http_client=httpx.Client(transport=httpx.MockTransport(lambda _: answer)),
        _strict_response_validation=False,
    )


def _call(caplog: pytest.LogCaptureFixture, **headers: str) -> None:
    caplog.set_level(logging.DEBUG)
    _client().get("/cards", cast_to=object, options=make_request_options(extra_headers=headers))


def test_a_call_header_that_carries_a_credential_is_logged_as_stars(caplog: pytest.LogCaptureFixture) -> None:
    _call(caplog, Authorization="Bearer secret_h", **{"X-Api-Key": "secret_k", "X-Other": "visible"})

    options = next(record.getMessage() for record in caplog.records if record.getMessage().startswith("Request options"))
    assert "'Authorization': '***'" in options and "'X-Api-Key': '***'" in options
    assert "'X-Other': 'visible'" in options
    assert "secret_h" not in caplog.text and "secret_k" not in caplog.text


def test_a_query_key_is_logged_as_stars_in_the_clients_line_and_in_httpxs(caplog: pytest.LogCaptureFixture) -> None:
    _call(caplog)

    sending = next(record.getMessage() for record in caplog.records if record.getMessage().startswith("Sending HTTP Request"))
    assert sending == f"Sending HTTP Request: GET {BASE_URL}/cards?api_key=***"
    httpx_line = next(record.getMessage() for record in caplog.records if record.name == "httpx")
    assert "api_key=***" in httpx_line
    assert "secret_q" not in caplog.text


def test_the_cookies_a_response_sets_are_logged_as_stars(caplog: pytest.LogCaptureFixture) -> None:
    _call(caplog)

    response_line = next(record.getMessage() for record in caplog.records if record.getMessage().startswith("HTTP Response"))
    assert "'set-cookie': '***'" in response_line.lower() and "cookie_v" not in caplog.text


def test_a_failed_calls_traceback_and_retry_line_hide_the_query_key(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    with pytest.raises(APIStatusError):
        _client(status=500, max_retries=1).get("/cards?access_token=secret_u&visible=1", cast_to=object)

    assert "Encountered httpx.HTTPStatusError" in caplog.text and "Traceback" in caplog.text
    assert "Retrying request to /cards?access_token=***&visible=1" in caplog.text
    assert "secret_q" not in caplog.text and "secret_u" not in caplog.text


@pytest.mark.parametrize("name", ["access_token", "refresh_token", "client_secret", "authorization", "Client_Secret"])
def test_a_field_that_holds_a_secret_is_logged_as_stars(caplog: pytest.LogCaptureFixture, name: str) -> None:
    caplog.set_level(logging.DEBUG)
    bodies = [{"visible": 1, "items": [{name: "s3cret"}]}, {"visible": 1, name: ["s3cret"]}]
    for body in bodies:
        _client().post("/cards", cast_to=object, body=body, options=make_request_options(extra_body={name: "s3cret"}))
    texts = [f"{name}=s3cret&visible=1&auth[{name}]=s3cret", f'{{"visible":1,"{name}":"s3cret"}}']
    for text in texts:
        _client().post("/cards", cast_to=object, content=text.encode())
    _client().get(
        "/cards",
        cast_to=object,
        options=make_request_options(
            extra_headers={"X-Acme-Access-Token": "s3cret", "X-Client-Secret": "s3cret"},
            extra_query={name: "s3cret", "nested": {name: "s3cret"}, "visible": 1},
        ),
    )

    options = [record.getMessage() for record in caplog.records if record.getMessage().startswith("Request options")]
    # Under Pydantic v1 the line leaves `content`, the two bodies sent as text, out.
    shown = [line for line in options if "visible" in line and "***" in line]
    assert len(options) == 5 and len(shown) == (3 if PYDANTIC_V1 else 5)
    assert "s3cret" not in caplog.text


def _log(argument: object) -> object:
    """What a line shows of one value it is given, after the filter."""
    record = logging.LogRecord("x", logging.DEBUG, "x", 1, "%s %s", (argument, 1), None)
    assert _logs.redaction_filter.filter(record) and isinstance(record.args, tuple)
    return record.args[0]


def _log_option(name: str, value: object) -> object:
    """What the request options line shows of one option, after the filter."""
    record = logging.LogRecord("x", logging.DEBUG, "x", 1, "Request options: %s", ({name: value},), None)
    assert _logs.redaction_filter.filter(record) and isinstance(record.args, dict)
    return record.args[name]


@pytest.mark.parametrize("name", CASES["secretNames"])
def test_a_secret_is_hidden_under_each_name_that_every_target_hides(name: str) -> None:
    assert _log(f'{{"{name}":"s3cret","n":"KEEP"}}') == f'{{"{name}":"***","n":"KEEP"}}'
    assert _log(f"n=KEEP&{name}=s3cret") == f"n=KEEP&{name}=***"
    for option in ("json_data", "extra_json", "params"):
        assert _log_option(option, {name: "s3cret", "n": "KEEP"}) == {name: "***", "n": "KEEP"}


@pytest.mark.parametrize("name", CASES["shownNames"])
def test_a_value_is_shown_under_each_name_that_every_target_shows(name: str) -> None:
    for text in (f'{{"{name}":"5"}}', f"{name}=5"):
        assert _log(text) == text
    assert _log_option("json_data", {name: "5"}) == {name: "5"}


@pytest.mark.parametrize("case", CASES["texts"])
def test_a_text_is_logged_as_every_target_logs_it(case: Dict[str, str]) -> None:
    assert _log(case["text"]) == case["logged"]
    assert _log_option("content", case["text"].encode()) == case["logged"].encode()
    assert _log_option("json_data", {"raw": case["text"]}) == {"raw": case["logged"]}
    assert _log(httpx.Headers({"X-Echo": case["text"]})) == {"x-echo": case["logged"]}


@pytest.mark.parametrize("case", CASES["addresses"])
def test_an_address_is_logged_as_every_target_logs_it(case: Dict[str, str]) -> None:
    assert _log_option("url", case["text"]) == case["logged"]
    assert str(_log(httpx.URL(case["text"]))) == case["logged"]
    assert _log(httpx.Headers({"Location": case["text"]})) == {"location": case["logged"]}


def test_the_headers_that_every_target_hides_are_hidden_and_no_other() -> None:
    headers = {name: "s3cret" for name in CASES["secretHeaders"]}
    assert _log_option("headers", headers) == {name: "***" for name in headers}
    shown = {name: "5" for name in CASES["shownHeaders"]}
    assert _log_option("headers", shown) == shown


def test_a_secret_in_a_tuple_or_in_a_pair_of_files_is_hidden() -> None:
    assert _log_option("json_data", {"items": ({"access_token": "s3cret"}, 1)}) == {"items": ({"access_token": "***"}, 1)}
    files = [("client_secret", (None, b"s3cret")), ("meta", (None, b'{"access_token":"s3cret"}')), ("a", b"\xff\x00")]
    assert _log_option("files", files) == [
        ("client_secret", "***"),
        ("meta", (None, b'{"access_token":"***"}')),
        ("a", b"\xff\x00"),
    ]


def test_a_text_body_keeps_its_characters_when_a_secret_in_it_is_hidden() -> None:
    logged = _log_option("content", '{"access_token":"s3cret","n":"\u20ac","half":"\\ud800"}'.encode())
    assert isinstance(logged, bytes)
    assert json.loads(logged) == {"access_token": "***", "n": "\u20ac", "half": "\ud800"}


def test_json_nested_too_deep_to_read_is_logged_up_to_its_first_secret() -> None:
    assert _log("[" * 100_000 + '{"access_token":"s3cret"') == "[" * 100_000 + '{"access_token":"***"'


@pytest.mark.parametrize("parts", CASES["longTexts"])
def test_a_long_text_is_read_in_linear_time(parts: Dict[str, str]) -> None:
    count = CASES["longTextLength"] // len(parts["unit"] + parts["closing"])
    text = parts["prefix"] + parts["unit"] * count + parts["suffix"] + parts["closing"] * count
    start = time.perf_counter()
    _log(text)
    _log_option("json_data", {text: "5"})
    _logs._redact_traceback(text)
    assert time.perf_counter() - start < 5


def _log_traceback(message: str) -> str:
    """The traceback a line shows of an error with this message."""
    try:
        raise ValueError(message)
    except ValueError:
        record = logging.LogRecord("x", logging.DEBUG, "x", 1, "failed", None, sys.exc_info())
    assert _logs.redaction_filter.filter(record) and record.exc_text is not None
    return record.exc_text


def test_a_traceback_is_shown_after_a_line_that_quotes_a_secret() -> None:
    shown = _log_traceback('{"access_token":"s3cret","n":"KEEP"}\n{"refresh_token":{\n"a":"s3cret"},"n":"KEEP"}')
    assert shown.endswith('\nValueError: {"access_token":"***","n":"KEEP"}\n{"refresh_token":"***","n":"KEEP"}')
    cut = _log_traceback('{"access_token":"s3cre\nthe end {"client_secret":"s3cre')
    assert cut.endswith('\nValueError: {"access_token":"***"\nthe end {"client_secret":"***"')


def test_a_traceback_that_quotes_json_or_a_header_hides_its_secrets() -> None:
    try:
        raise ValueError('Authorization: Bearer s3cret\nthe answer was {"n":"KEEP","access_token":"s3cret"}')
    except ValueError:
        record = logging.LogRecord("x", logging.DEBUG, "x", 1, "failed", None, sys.exc_info())
    assert _logs.redaction_filter.filter(record)
    assert record.exc_text is not None and "KEEP" in record.exc_text and "s3cret" not in record.exc_text


@pytest.mark.parametrize(("value", "level"), [("debug", logging.DEBUG), ("info", logging.INFO)])
def test_the_log_variable_turns_on_the_package_and_httpx_loggers(
    monkeypatch: pytest.MonkeyPatch, value: str, level: int
) -> None:
    monkeypatch.setenv("STAINLEX_ENV_PREFIX_LOG", value)
    before = (_logs.logger.level, _logs.httpx_logger.level)
    try:
        _logs.setup_logging()
        assert (_logs.logger.level, _logs.httpx_logger.level) == (level, level)
    finally:
        _logs.logger.setLevel(before[0])
        _logs.httpx_logger.setLevel(before[1])


def test_any_other_value_leaves_the_loggers_alone(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("STAINLEX_ENV_PREFIX_LOG", "warn")
    before = (_logs.logger.level, _logs.httpx_logger.level)

    _logs.setup_logging()

    assert (_logs.logger.level, _logs.httpx_logger.level) == before
