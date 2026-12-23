from __future__ import annotations

import asyncio
from typing import Any, Dict, List, Optional

import httpx

from _stainlex_pkg import Acme, AsyncAcme

# Two pages whose items and holder have camelCase wire names, `pageItems` and `resultInfo`, which
# the page reads through `FieldInfo(alias=...)` (M18 task 1387, review I1).
PAGES: Dict[Optional[str], Dict[str, Any]] = {
    None: {"pageItems": [{"id": "z1"}, {"id": "z2"}], "resultInfo": {"cursor": "c2"}},
    "c2": {"pageItems": [{"id": "z3"}], "resultInfo": {"cursor": None}},
}


def _transport(requests: List[httpx.Request]) -> httpx.MockTransport:
    def reply(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, json=PAGES[request.url.params.get("cursor")])

    return httpx.MockTransport(reply)


def test_camel_case_items_and_holder_fill_the_page_and_page_on() -> None:
    requests: List[httpx.Request] = []
    client = Acme(http_client=httpx.Client(transport=_transport(requests)))

    first = client.zones.list()

    assert [zone.id for zone in first.page_items] == ["z1", "z2"]
    assert first.result_info is not None and first.result_info.cursor == "c2"
    assert [zone.id for zone in client.zones.list()] == ["z1", "z2", "z3"]
    assert [request.url.params.get("cursor") for request in requests] == [None, None, "c2"]


def test_camel_case_items_and_holder_page_on_async() -> None:
    requests: List[httpx.Request] = []
    client = AsyncAcme(http_client=httpx.AsyncClient(transport=_transport(requests)))

    async def walk() -> List[str]:
        return [zone.id async for zone in client.zones.list()]

    assert asyncio.run(walk()) == ["z1", "z2", "z3"]
    assert len(requests) == 2
