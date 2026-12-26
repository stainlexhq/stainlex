import os
import re
import json
import logging
from typing import Dict, Mapping, TypeVar, Iterable
from urllib.parse import unquote_plus

import httpx
from typing_extensions import override

from ._utils import is_dict, is_list, is_tuple

logger: logging.Logger = logging.getLogger("_stainlex_pkg")
httpx_logger: logging.Logger = logging.getLogger("httpx")

# The level each accepted value of the environment variable turns on.
_LEVELS = {"debug": logging.DEBUG, "info": logging.INFO}

REDACTED = "***"

_NameT = TypeVar("_NameT")

# The header names whose values are credentials (lower case): these always, and the ones the SDK registers.
REDACTED_HEADER_NAMES = {"authorization", "proxy-authorization", "cookie", "set-cookie"}

# The query parameters whose values are credentials (lower case).
REDACTED_QUERY_NAMES: set[str] = set()

# The end of the name of a field that holds a secret in any API, such as `access_token`, `oauthAccessToken` or
# `auth[client-secret]`; and of a name that is `authorization`, after a separator or a change of case.
_NAME_END = r"\]*(?:\[[0-9]*\])*\Z"
_SECRET_NAME = re.compile(rf"(?:access[_-]?token|client[_-]?secret|refresh[_-]?token){_NAME_END}", re.IGNORECASE)
_AUTHORIZATION_NAME = re.compile(
    rf"(?:(?i:(?:^|[^a-z0-9])authorization)|Authorization|[a-z0-9]AUTHORIZATION){_NAME_END}"
)

# A header named after such a field, such as `X-Acme-Access-Token`.
_SECRET_HEADER = re.compile(r"(?:access|refresh)[_-]?token|client[_-]?secret|authorization\Z", re.IGNORECASE)

# The user part of an address, which can hold a password, and an `Authorization` header that a text quotes.
_USER_INFO = re.compile(r'://[^/?#\s"\\]*@')
_AUTHORIZATION_LINE = re.compile(r"((?:^|[^a-z0-9/])authorization[ \t]*:[ \t]*)[^\s][^\r\n]*", re.IGNORECASE)

# The name of a parameter of a form or an address, up to its value; that value; and the name of a JSON field. The `&`
# between two parameters can be written as in HTML, as `&amp;`, or as in JSON, as `\u0026`.
_PARAMETER = re.compile(r"""(?:^|[?#\s"']|(?:&|\\u0026)(?:amp;)?)([^=&?#\s"'\\]+)=""")
_PARAMETER_VALUE = re.compile(r'(?:(?!\\u0026)[^&\s"])*')
_JSON_FIELD = re.compile(r'"([^"\\]*)\\*"\s*:\s*')


def register_credential_names(*, headers: Iterable[str] = (), queries: Iterable[str] = ()) -> None:
    """Adds the header and query names an SDK sends credentials in, so no log line shows their values."""
    REDACTED_HEADER_NAMES.update(name.lower() for name in headers)
    REDACTED_QUERY_NAMES.update(name.lower() for name in queries)


def _is_secret_field(name: object) -> bool:
    """Whether a field holds a secret; a nested form field counts by its last part too, as `auth[client_secret]`."""
    text = str(name)
    names = (text.lower(), re.split(r"[\[.]", text.lower().rstrip("]"))[-1])
    return bool(
        _SECRET_NAME.search(text) or _AUTHORIZATION_NAME.search(text) or not REDACTED_QUERY_NAMES.isdisjoint(names)
    )


def _is_credential(name: object, value: object) -> bool:
    """Whether a field of a body is hidden. An `authorization` that is an object, a list of them, a number or a
    boolean is no credential, such as the authorization of a card payment."""
    if not _is_secret_field(name):
        return False
    if not _AUTHORIZATION_NAME.search(str(name)):
        return True
    if is_list(value) or is_tuple(value):
        return any(isinstance(item, (str, bytes)) for item in value)
    return not (value is None or is_dict(value) or isinstance(value, (int, float)))


def _redact_headers(headers: Mapping[_NameT, object]) -> Dict[_NameT, object]:
    return {
        name: REDACTED
        if str(name).lower() in REDACTED_HEADER_NAMES or _SECRET_HEADER.search(str(name))
        else _redact_value(value)
        for name, value in headers.items()
    }


def _redact_field(name: object, value: object) -> object:
    return REDACTED if _is_credential(name, value) else _redact_value(value)


def _redact_parameters(text: str) -> str:
    """A text without the value of each parameter, of a form or an address in it, that is a credential."""
    parts: list[str] = []
    shown = 0
    for match in _PARAMETER.finditer(text):
        if match.start() < shown or not _is_secret_field(unquote_plus(match[1])):
            continue
        parts += [text[shown : match.end()], REDACTED]
        value = _PARAMETER_VALUE.match(text, match.end())
        shown = value.end() if value else match.end()
    return "".join(parts) + text[shown:]


def _redact_quotes(text: str) -> str:
    """A text without the credentials of an address, a form or an `Authorization` header in it."""
    return _redact_parameters(_AUTHORIZATION_LINE.sub(rf"\g<1>{REDACTED}", _USER_INFO.sub("://", text)))


def _is_secret_json(text: str, field: re.Match[str]) -> bool:
    """Whether a JSON field in a text is hidden, by its name and the first character of its value."""
    may_hold_text = text[field.end() : field.end() + 1] in ('"', "\\", "[")
    return _is_secret_field(field[1]) and (may_hold_text or not _AUTHORIZATION_NAME.search(field[1]))


def _redact_plain_text(text: str) -> str:
    """A text without the credentials that it quotes. JSON in it, such as one cut short, ends at its first secret."""
    text = _redact_quotes(text)
    for field in _JSON_FIELD.finditer(text):
        if _is_secret_json(text, field):
            return f'{text[: field.end()]}"{REDACTED}"'
    return text


def _redact_traceback(text: str) -> str:
    """A traceback without the credentials that it quotes. A secret in JSON that cannot be read, such as one cut short,
    is hidden up to the end of its line, so the error's type and message are still shown."""
    text = _redact_quotes(text)
    decoder = json.JSONDecoder()
    parts: list[str] = []
    shown = 0
    is_readable = True
    for field in _JSON_FIELD.finditer(text):
        if field.start() < shown or not _is_secret_json(text, field):
            continue
        parts += [text[shown : field.end()], f'"{REDACTED}"']
        shown = -1
        if is_readable:
            try:
                shown = decoder.raw_decode(text, field.end())[1]
            except (ValueError, RecursionError):
                # Not tried again: each try may read all of the text.
                is_readable = False
        if shown < 0:
            line_end = text.find("\n", field.end())
            shown = len(text) if line_end < 0 else line_end
    return "".join(parts) + text[shown:]


def _redact_text(text: str) -> str:
    """A body sent as text, an address or a header's value, without the values that are credentials. JSON is read as a
    dict body is, and kept as it was written when it holds none."""
    plain = _redact_plain_text(text)
    if text.lstrip()[:1] not in ("{", "["):
        return plain
    try:
        parsed: object = json.loads(text)
        redacted = _redact_value(parsed)
        # ASCII, so that any character of the text can be written back as bytes.
        return text if plain == text and redacted == parsed else json.dumps(redacted, separators=(",", ":"))
    except (ValueError, RecursionError):
        return plain


def _redact_value(value: object) -> object:
    """A value a line prints, or a part of one, without the value of any field that holds a secret, however deep."""
    if is_dict(value):
        return {name: _redact_field(name, item) for name, item in value.items()}
    if is_list(value):
        return [_redact_value(item) for item in value]
    if is_tuple(value):
        if len(value) == 2 and isinstance(value[0], str):
            # A field of a form or of `files`, by its name.
            return (value[0], _redact_field(value[0], value[1]))
        return tuple(_redact_value(item) for item in value)
    if isinstance(value, httpx.URL):
        return httpx.URL(_redact_parameters(_USER_INFO.sub("://", str(value))))
    if isinstance(value, httpx.Headers):
        return _redact_headers(dict(value.multi_items()))
    if isinstance(value, str):
        return _redact_text(value)
    if isinstance(value, (bytes, bytearray)):
        return _redact_text(value.decode("utf-8", "surrogateescape")).encode("utf-8", "surrogateescape")
    return value


def _redact_options(options: Mapping[str, object]) -> Dict[str, object]:
    """The request options as they are logged: `headers`, `params`, `files`, the address and the body redacted."""
    return {
        name: _redact_headers(value) if name == "headers" and is_dict(value) else _redact_value(value)
        for name, value in options.items()
    }


class SensitiveValuesFilter(logging.Filter):
    """Redacts the credentials a log record holds: the `headers`, `params`, address and body of the request
    options line, the URLs and the response headers the other lines are given, and the URL, header or JSON an
    error's traceback quotes."""

    @override
    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        if isinstance(args, Mapping):
            record.args = _redact_options(args)
        elif isinstance(args, tuple):
            record.args = tuple(_redact_value(argument) for argument in args)
        if record.exc_info and not record.exc_text:
            # A formatter prints this text instead of formatting the traceback itself.
            record.exc_text = _redact_traceback(logging.Formatter().formatException(record.exc_info))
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
