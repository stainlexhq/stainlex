"""Logging: `STAINLEX_ENV_PREFIX_LOG` picks the level, and no credential reaches a log line.

A credential is redacted as `***` wherever the client logs it: a call's headers in the request options,
a query key in a logged URL (this client's and httpx's own line), and the cookies a response sets. The
names are the ones the SDK registers, besides the always-sensitive `Authorization` and cookie headers and
the fields that hold a secret in any API, such as `client_secret`, in a header, an address or a body.
"""

from __future__ import annotations

import logging
from typing import Dict, Iterator

import httpx
import pytest

from _stainlex_pkg._utils import _logs
from _stainlex_pkg._compat import PYDANTIC_V1
from _stainlex_pkg._exceptions import APIStatusError
from _stainlex_pkg._base_client import SyncAPIClient, make_request_options

BASE_URL = "http://localhost:4010"
LOGGER = "_stainlex_pkg._base_client"


class _Client(SyncAPIClient):
    @property
    def default_query(self) -> Dict[str, object]:
        return {**super().default_query, "api_key": "secret_q"}

    def _make_status_error(self, err_msg: str, *, body: object, response: httpx.Response) -> APIStatusError:
        return APIStatusError(err_msg, response=response, body=body)


@pytest.fixture(autouse=True)
def _registered_names() -> Iterator[None]:
    names = (set(_logs.REDACTED_HEADER_NAMES), set(_logs.REDACTED_QUERY_NAMES))
    _logs.register_credential_names(headers=["X-Api-Key"], queries=["api_key"])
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
    bodies = [{"visible": 1, "items": [{name: "s3cret"}]}, {"visible": 1, name: {"value": "s3cret"}}]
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
