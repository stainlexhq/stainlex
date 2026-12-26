import os
import re
import logging
from typing import Dict, Mapping, TypeVar, Iterable
from urllib.parse import unquote_plus

import httpx
from typing_extensions import override

from ._utils import is_dict, is_list

logger: logging.Logger = logging.getLogger("_stainlex_pkg")
httpx_logger: logging.Logger = logging.getLogger("httpx")

# The level each accepted value of the environment variable turns on.
_LEVELS = {"debug": logging.DEBUG, "info": logging.INFO}

REDACTED = "***"

_NameT = TypeVar("_NameT")

# The header names whose values are credentials (lower case): these always, and the ones the SDK registers.
REDACTED_HEADER_NAMES = {"authorization", "proxy-authorization", "cookie", "set-cookie"}

# The query parameters whose values are credentials, as the SDK spells them.
REDACTED_QUERY_NAMES: set[str] = set()

# The fields that hold a secret in any API, in a header, an address or a body (lower case).
_SECRET_FIELDS = {"access_token", "authorization", "client_secret", "refresh_token"}

# A header named after such a field, such as `X-Acme-Access-Token`.
_SECRET_HEADER = re.compile(r"(?:access|refresh)[-_]token|client[-_]secret", re.IGNORECASE)

# One `name=value` of an address or a form, and one JSON field that holds a secret, with all that follows it.
_PARAMETER = re.compile(r"""((?:^|[?&#\s"'])([^=&?#\s"']+)=)[^&\s"']*""")
_SECRET_JSON = re.compile(rf"""("(?:{'|'.join(sorted(_SECRET_FIELDS))})\\*"\s*:\s*).*""", re.IGNORECASE | re.DOTALL)


def register_credential_names(*, headers: Iterable[str] = (), queries: Iterable[str] = ()) -> None:
    """Adds the header and query names an SDK sends credentials in, so no log line shows their values."""
    REDACTED_HEADER_NAMES.update(name.lower() for name in headers)
    REDACTED_QUERY_NAMES.update(queries)


def _is_secret_field(name: object) -> bool:
    """Whether a field holds a secret; a nested form field counts by its last part, as `auth[client_secret]`."""
    return re.split(r"[\[\].]+", str(name).lower().rstrip("]"))[-1] in _SECRET_FIELDS


def _is_secret_parameter(name: object) -> bool:
    return name in REDACTED_QUERY_NAMES or _is_secret_field(name)


def _redact_headers(headers: Mapping[_NameT, object]) -> Dict[_NameT, object]:
    return {
        name: REDACTED if str(name).lower() in REDACTED_HEADER_NAMES or _SECRET_HEADER.search(str(name)) else value
        for name, value in headers.items()
    }


def _redact_params(params: Mapping[_NameT, object]) -> Dict[_NameT, object]:
    return {name: REDACTED if _is_secret_parameter(name) else _redact_fields(value) for name, value in params.items()}


def _redact_fields(value: object) -> object:
    """A body, or a part of one, without the value of any field that holds a secret, however deep."""
    if is_dict(value):
        return {name: REDACTED if _is_secret_field(name) else _redact_fields(item) for name, item in value.items()}
    if is_list(value):
        return [_redact_fields(item) for item in value]
    return value


def _redact_parameter(match: re.Match[str]) -> str:
    return f"{match[1]}{REDACTED}" if _is_secret_parameter(unquote_plus(match[2])) else match[0]


def _redact_text(text: str) -> str:
    """An address, or a body sent as text, without the values that are credentials."""
    return _SECRET_JSON.sub(rf'\1"{REDACTED}"', _PARAMETER.sub(_redact_parameter, text))


def _redact_url(url: httpx.URL) -> httpx.URL:
    parts: list[str] = []
    for part in url.query.decode("ascii").split("&"):
        name, equals, _ = part.partition("=")
        parts.append(f"{name}={REDACTED}" if equals and _is_secret_parameter(unquote_plus(name)) else part)
    return url.copy_with(query="&".join(parts).encode("ascii")) if url.query else url


def _redact_argument(argument: object) -> object:
    if isinstance(argument, httpx.URL):
        return _redact_url(argument)
    if isinstance(argument, httpx.Headers):
        return _redact_headers(dict(argument.multi_items()))
    if isinstance(argument, str):
        return _redact_text(argument)
    if isinstance(argument, (bytes, bytearray)):
        # Latin-1 maps every byte to one character and back.
        return _redact_text(argument.decode("latin-1")).encode("latin-1")
    return argument


def _redact_options(options: Mapping[str, object]) -> Dict[str, object]:
    """The request options as they are logged: `headers`, `params`, the address and the body redacted."""
    redacted: Dict[str, object] = {}
    for name, value in options.items():
        if name == "headers" and is_dict(value):
            redacted[name] = _redact_headers(value)
        elif name == "params" and is_dict(value):
            redacted[name] = _redact_params(value)
        elif name in ("json_data", "extra_json") and not isinstance(value, (str, bytes, bytearray)):
            redacted[name] = _redact_fields(value)
        else:
            redacted[name] = _redact_argument(value)
    return redacted


class SensitiveValuesFilter(logging.Filter):
    """Redacts the credentials a log record holds: the `headers`, `params`, address and body of the request
    options line, the URLs and the response headers the other lines are given, and the URL an error's traceback
    quotes."""

    @override
    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        if isinstance(args, Mapping):
            record.args = _redact_options(args)
        elif isinstance(args, tuple):
            record.args = tuple(_redact_argument(argument) for argument in args)
        if record.exc_info and not record.exc_text:
            # A formatter prints this text instead of formatting the traceback itself.
            record.exc_text = _PARAMETER.sub(_redact_parameter, logging.Formatter().formatException(record.exc_info))
        return True


redaction_filter = SensitiveValuesFilter()


def _basic_config() -> None:
    # A line reads like: [2023-10-05 14:12:26 - _stainlex_pkg._base_client:818 - DEBUG] HTTP Request: GET ...
    logging.basicConfig(
        format="[%(asctime)s - %(name)s:%(lineno)d - %(levelname)s] %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )


def setup_logging() -> None:
    # httpx logs the request line itself, with the URL, so its records are redacted too.
    httpx_logger.addFilter(redaction_filter)
    level = _LEVELS.get(os.environ.get("STAINLEX_ENV_PREFIX_LOG") or "")
    if level is None:
        return

    _basic_config()
    logger.setLevel(level)
    httpx_logger.setLevel(level)
