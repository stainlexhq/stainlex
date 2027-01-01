from __future__ import annotations

import io
import re
from typing import List
from pathlib import Path

import httpx
import pytest

from _stainlex_pkg import Acme, AsyncAcme
from _stainlex_pkg._response import BinaryAPIResponse

STORED = {"id": "file_1"}


def _client(handler: httpx.MockTransport, **options: object) -> Acme:
    return Acme(api_key="k", http_client=httpx.Client(transport=handler), **options)  # type: ignore[arg-type]


def _recording(requests: List[httpx.Request], *statuses: int) -> httpx.MockTransport:
    """Answers each request with the next status of `statuses` (200 once they are spent)."""
    remaining = list(statuses)

    def reply(request: httpx.Request) -> httpx.Response:
        request.read()
        requests.append(request)
        status = remaining.pop(0) if remaining else 200
        if request.url.path.endswith("/content"):
            return httpx.Response(status, content=b"%PDF-bytes", headers={"content-type": "application/pdf"})
        if request.url.path.endswith("/summary"):
            return httpx.Response(status, text="a short summary", headers={"content-type": "text/plain"})
        return httpx.Response(status, json=STORED)

    return httpx.MockTransport(reply)


def _parts(request: httpx.Request) -> List[bytes]:
    """The parts of a multipart request, split on its boundary."""
    boundary = re.search(r"boundary=(\S+)", request.headers["content-type"])
    assert boundary is not None, request.headers
    return [part for part in request.content.split(b"--" + boundary.group(1).encode()) if part.strip(b"-\r\n")]


def _names(request: httpx.Request) -> List[str]:
    return [m.group(1).decode() for part in _parts(request) if (m := re.search(rb'name="([^"]*)"', part))]


def test_a_multipart_upload_sends_the_file_part_and_the_text_parts() -> None:
    requests: List[httpx.Request] = []
    client = _client(_recording(requests))

    stored = client.files.upload(
        file=("report.pdf", b"pdf-bytes", "application/pdf"),
        purpose="p",
        tags=["a", "b"],
        meta={"k": "v"},
    )

    assert stored.id == "file_1"
    [request] = requests
    assert request.headers["content-type"].startswith("multipart/form-data; boundary=")
    file_part = next(part for part in _parts(request) if b'name="file"' in part)
    assert b'filename="report.pdf"' in file_part
    assert b"Content-Type: application/pdf" in file_part
    assert file_part.endswith(b"pdf-bytes\r\n")
    assert sorted(_names(request)) == ["file", "meta[k]", "purpose", "tags[]", "tags[]"]



def test_a_path_parameter_and_a_header_beside_an_upload_are_no_form_fields() -> None:
    requests: List[httpx.Request] = []

    _client(_recording(requests)).files.upload_scoped(
        workspace_id="w1", x_trace_id="t1", file=b"bytes", purpose="p", tags=["a"]
    )

    [request] = requests
    assert request.url.raw_path == b"/workspaces/w1/files"
    assert request.headers["x-trace-id"] == "t1"
    assert sorted(_names(request)) == ["file", "purpose", "tags[]"]


@pytest.mark.asyncio
async def test_the_async_twin_sends_a_path_parameter_in_the_path_alone() -> None:
    requests: List[httpx.Request] = []
    client = AsyncAcme(api_key="k", http_client=httpx.AsyncClient(transport=_recording(requests)))

    await client.files.upload_scoped(workspace_id="w1", x_trace_id="t1", file=b"bytes")

    [request] = requests
    assert request.url.raw_path == b"/workspaces/w1/files"
    assert _names(request) == ["file"]


def test_a_path_like_file_is_read_and_named_after_its_file(tmp_path: Path) -> None:
    requests: List[httpx.Request] = []
    path = tmp_path / "notes.txt"
    path.write_bytes(b"from-a-path")

    _client(_recording(requests)).files.upload(file=path)

    [request] = requests
    file_part = next(part for part in _parts(request) if b'name="file"' in part)
    assert b'filename="notes.txt"' in file_part
    assert b"from-a-path" in file_part


def test_a_call_with_no_file_is_still_multipart() -> None:
    requests: List[httpx.Request] = []

    _client(_recording(requests)).files.upload(meta={"k": "v"})

    [request] = requests
    assert request.headers["content-type"].startswith("multipart/form-data; boundary=")
    assert _names(request) == ["meta[k]"]


def test_an_upload_from_a_stream_is_replayed_by_a_retry() -> None:
    requests: List[httpx.Request] = []
    client = _client(_recording(requests, 503, 200), max_retries=1)

    client.files.upload(file=("s.bin", io.BytesIO(b"stream-bytes"), "application/octet-stream"))

    assert len(requests) == 2
    for request in requests:
        assert b"stream-bytes" in request.content


def test_the_callers_content_type_is_kept_over_the_multipart_default() -> None:
    requests: List[httpx.Request] = []

    _client(_recording(requests)).files.upload(
        file=b"x", extra_headers={"Content-Type": "multipart/form-data; boundary=fixed"}
    )

    assert requests[0].headers["content-type"] == "multipart/form-data; boundary=fixed"


def test_a_raw_body_is_sent_as_its_bytes_under_the_spec_media_type(tmp_path: Path) -> None:
    requests: List[httpx.Request] = []
    client = _client(_recording(requests))

    client.files.put_raw("file_1", b"\x00\x01raw")
    path = tmp_path / "raw.bin"
    path.write_bytes(b"from-a-path")
    client.files.put_raw("file_1", path)

    assert [(r.method, r.url.path, r.headers["content-type"], r.content) for r in requests] == [
        ("PUT", "/files/file_1/raw", "application/octet-stream", b"\x00\x01raw"),
        ("PUT", "/files/file_1/raw", "application/octet-stream", b"from-a-path"),
    ]


def test_a_text_body_is_sent_as_its_encoded_string() -> None:
    requests: List[httpx.Request] = []

    _client(_recording(requests)).files.put_note("file_1", "a short note")

    [request] = requests
    assert request.headers["content-type"] == "text/plain"
    assert request.content == b"a short note"


def test_a_binary_response_is_the_bytes_and_asks_for_its_media_type() -> None:
    requests: List[httpx.Request] = []

    response = _client(_recording(requests)).files.download("file_1")

    assert isinstance(response, BinaryAPIResponse)
    assert response.read() == b"%PDF-bytes"
    assert requests[0].headers["accept"] == "application/pdf"


def test_a_binary_response_is_written_to_a_file_through_the_streaming_wrapper(tmp_path: Path) -> None:
    requests: List[httpx.Request] = []
    target = tmp_path / "out.pdf"

    with _client(_recording(requests)).files.with_streaming_response.download("file_1") as response:
        response.stream_to_file(target)

    assert target.read_bytes() == b"%PDF-bytes"


def test_the_raw_wrapper_returns_the_binary_response_object() -> None:
    requests: List[httpx.Request] = []

    response = _client(_recording(requests)).files.with_raw_response.download("file_1")

    assert isinstance(response, BinaryAPIResponse)
    assert response.read() == b"%PDF-bytes"


def test_a_text_response_is_the_body_as_a_string() -> None:
    requests: List[httpx.Request] = []

    summary = _client(_recording(requests)).files.summary("file_1")

    assert summary == "a short summary"
    assert requests[0].headers["accept"] == "text/plain"


@pytest.mark.asyncio
async def test_the_async_twin_uploads_and_sends_a_raw_body() -> None:
    requests: List[httpx.Request] = []
    client = AsyncAcme(api_key="k", http_client=httpx.AsyncClient(transport=_recording(requests)))

    await client.files.upload(file=("a.txt", b"async-bytes", "text/plain"), tags=["x"])
    await client.files.put_raw("file_1", b"async-raw")
    binary = await client.files.download("file_1")

    assert b"async-bytes" in requests[0].content
    assert b'name="tags[]"' in requests[0].content
    assert requests[1].content == b"async-raw"
    assert await binary.read() == b"%PDF-bytes"
