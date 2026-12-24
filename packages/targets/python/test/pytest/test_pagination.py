from __future__ import annotations

import json
from typing import Any, Dict, List, Optional

import httpx

from _stainlex_pkg._resource import SyncAPIResource
from _stainlex_pkg.pagination import (
    SyncURLPage,
    SyncLinkPage,
    SyncOffsetPage,
    SyncOpenOffsetPage,
    SyncSinglePage,
    SyncSearchPage,
    SyncTokenPage,
    SyncCursorPage,
    AsyncCursorPage,
    SyncCursorIDPage,
    AsyncCursorIDPage,
)
from _stainlex_pkg._exceptions import APIStatusError
from _stainlex_pkg.types.card import Card
from _stainlex_pkg._base_client import SyncAPIClient, AsyncAPIClient, make_request_options

BASE_URL = "http://localhost:4010"

# Two pages of cards chained by the `after` query parameter (the `cursor` scheme).
CURSOR_PAGES: Dict[Optional[str], Dict[str, Any]] = {
    None: {"data": [{"id": "a"}, {"id": "b"}], "next_cursor": "p2", "has_more": True},
    "p2": {"data": [{"id": "c"}], "next_cursor": "p3", "has_more": False},
}

# Pages chained by `starting_after` and, backwards, `ending_before` (the `cursor_id` scheme).
ID_PAGES: Dict[Optional[str], Dict[str, Any]] = {
    None: {"data": [{"id": "a"}, {"id": "b"}], "has_more": True},
    "b": {"data": [{"id": "c"}], "has_more": False},
}
BACKWARD_PAGES: Dict[Optional[str], Dict[str, Any]] = {
    "z": {"data": [{"id": "x"}, {"id": "y"}], "has_more": True},
    "x": {"data": [{"id": "w"}], "has_more": False},
}


class Acme(SyncAPIClient):
    def _make_status_error(self, err_msg: str, *, body: object, response: httpx.Response) -> APIStatusError:
        return APIStatusError(err_msg, response=response, body=body)


class AsyncAcme(AsyncAPIClient):
    def _make_status_error(self, err_msg: str, *, body: object, response: httpx.Response) -> APIStatusError:
        return APIStatusError(err_msg, response=response, body=body)


# The `cursor` scheme with a previous pair: `before` pages backwards from the first cursor.
TOKEN_PAGES: Dict[Optional[str], Dict[str, Any]] = {
    "z": {"data": [{"id": "x"}], "next_cursor": "n1", "first": "f1"},
    "f1": {"data": [{"id": "w"}], "next_cursor": None, "first": None},
    "n1": {"data": [{"id": "y"}], "next_cursor": None, "first": None},
    None: {"data": [{"id": "a"}], "next_cursor": "n1", "first": "f0"},
}

# The `cursor` scheme sent in the JSON body: the cursor is a body field of a POST.
SEARCH_PAGES: Dict[Optional[str], Dict[str, Any]] = {
    None: {"data": [{"id": "a"}], "next_cursor": "s2"},
    "s2": {"data": [{"id": "b"}], "next_cursor": None},
}


# Pages chained by the `offset` query parameter (the `offset` scheme, task 1326): five payouts in
# pages of two, the stated total ending the list; and a list whose total is never reached, which an
# empty page ends.
OFFSET_PAGES: Dict[Optional[str], Dict[str, Any]] = {
    None: {"data": [{"id": "po_1"}, {"id": "po_2"}], "total": 5},
    "2": {"data": [{"id": "po_3"}, {"id": "po_4"}], "total": 5},
    "4": {"data": [{"id": "po_5"}], "total": 5},
}
SHORT_OFFSET_PAGES: Dict[Optional[str], Dict[str, Any]] = {
    None: {"data": [{"id": "po_1"}, {"id": "po_2"}], "total": 10},
    "2": {"data": [], "total": 10},
}

# Pages chained by a full next URL (the `cursor_url` scheme, task 1383): in a body field, three pages
# the last of which names none; and in the `Link` header's `rel="next"` target, two pages.
URL_PAGES: Dict[Optional[str], Dict[str, Any]] = {
    None: {"data": [{"id": "u1"}], "next": f"{BASE_URL}/urls?cursor=c2"},
    "c2": {"data": [{"id": "u2"}], "next": f"{BASE_URL}/urls?cursor=c3"},
    "c3": {"data": [{"id": "u3"}], "next": None},
}
LINK_NEXT = f'<{BASE_URL}/links?page=0>; rel="prev", <{BASE_URL}/links?page=2>; rel="next"'

# Pages chained by the `offset` query parameter with no total (task 1385): only the empty page ends
# the list.
OPEN_OFFSET_PAGES: Dict[Optional[str], Dict[str, Any]] = {
    None: {"data": [{"id": "po_1"}, {"id": "po_2"}]},
    "2": {"data": [{"id": "po_3"}]},
    "3": {"data": []},
}


def _transport(requests: List[httpx.Request]) -> httpx.MockTransport:
    def reply(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        params = request.url.params
        if request.url.path == "/urls":
            return httpx.Response(200, json=URL_PAGES[params.get("cursor")])
        if request.url.path == "/links":
            if params.get("page") == "2":
                return httpx.Response(200, json={"data": [{"id": "l2"}]})
            return httpx.Response(200, json={"data": [{"id": "l1"}]}, headers={"Link": LINK_NEXT})
        if request.url.path == "/open-payouts":
            return httpx.Response(200, json=OPEN_OFFSET_PAGES[params.get("offset")])
        if request.url.path == "/payouts":
            return httpx.Response(200, json=OFFSET_PAGES[params.get("offset")])
        if request.url.path == "/short-payouts":
            return httpx.Response(200, json=SHORT_OFFSET_PAGES[params.get("offset")])
        if request.url.path == "/tokens":
            return httpx.Response(200, json=TOKEN_PAGES[params.get("before") or params.get("after")])
        if request.url.path == "/singles":
            return httpx.Response(200, json={"items": [{"id": "only"}]})
        if request.url.path == "/search":
            return httpx.Response(200, json=SEARCH_PAGES[json.loads(request.content).get("cursor")])
        if "ending_before" in params:
            return httpx.Response(200, json=BACKWARD_PAGES[params["ending_before"]])
        if "starting_after" in params or request.url.path == "/cards":
            return httpx.Response(200, json=ID_PAGES[params.get("starting_after")])
        return httpx.Response(200, json=CURSOR_PAGES[params.get("after")])

    return httpx.MockTransport(reply)


def _sync_resource(requests: List[httpx.Request]) -> SyncAPIResource:
    client = Acme(
        version="1",
        base_url=BASE_URL,
        http_client=httpx.Client(transport=_transport(requests)),
        _strict_response_validation=False,
    )
    return SyncAPIResource(client)


def _async_client(requests: List[httpx.Request]) -> AsyncAcme:
    return AsyncAcme(
        version="1",
        base_url=BASE_URL,
        http_client=httpx.AsyncClient(transport=_transport(requests)),
        _strict_response_validation=False,
    )


def test_a_cursor_list_walks_two_pages_through_get_api_list() -> None:
    requests: List[httpx.Request] = []
    page = _sync_resource(requests)._get_api_list("/accounts", model=Card, page=SyncCursorPage[Card])

    items = list(page)

    assert [item.id for item in items] == ["a", "b", "c"]
    assert all(isinstance(item, Card) for item in items)
    assert [request.url.params.get("after") for request in requests] == [None, "p2"]


def test_has_more_false_stops_a_page_that_still_names_a_cursor() -> None:
    requests: List[httpx.Request] = []
    page = _sync_resource(requests)._get_api_list(
        "/accounts", model=Card, page=SyncCursorPage[Card], options=make_request_options(extra_query={"after": "p2"})
    )

    assert not page.has_next_page()
    assert [item.id for item in page] == ["c"]
    assert len(requests) == 1


def test_a_cursor_id_list_pages_on_the_last_items_id() -> None:
    requests: List[httpx.Request] = []
    page = _sync_resource(requests)._get_api_list("/cards", model=Card, page=SyncCursorIDPage[Card])

    assert [item.id for item in page] == ["a", "b", "c"]
    assert [request.url.params.get("starting_after") for request in requests] == [None, "b"]


def test_a_cursor_id_list_that_sent_the_previous_parameter_pages_backwards_from_the_first_item() -> None:
    requests: List[httpx.Request] = []
    page = _sync_resource(requests)._get_api_list(
        "/cards",
        model=Card,
        page=SyncCursorIDPage[Card],
        options=make_request_options(extra_query={"ending_before": "z"}),
    )

    assert [item.id for item in page] == ["x", "y", "w"]
    assert [request.url.params.get("ending_before") for request in requests] == ["z", "x"]


async def test_the_async_pages_walk_the_same_way() -> None:
    requests: List[httpx.Request] = []
    client = _async_client(requests)

    cursor_items = [item.id async for item in client.get_api_list("/accounts", model=Card, page=AsyncCursorPage[Card])]
    id_items = [item.id async for item in client.get_api_list("/cards", model=Card, page=AsyncCursorIDPage[Card])]

    assert cursor_items == ["a", "b", "c"]
    assert id_items == ["a", "b", "c"]
    assert [request.url.params.get("starting_after") for request in requests[2:]] == [None, "b"]


def test_a_cursor_with_a_previous_pair_pages_backwards_when_the_request_sent_the_previous_parameter() -> None:
    requests: List[httpx.Request] = []
    resource = _sync_resource(requests)

    backward = resource._get_api_list(
        "/tokens",
        model=Card,
        page=SyncTokenPage[Card],
        options=make_request_options(extra_query={"before": "z"}),
    )
    assert [item.id for item in backward] == ["x", "w"]
    assert [request.url.params.get("before") for request in requests] == ["z", "f1"]

    requests.clear()
    forward = resource._get_api_list("/tokens", model=Card, page=SyncTokenPage[Card])
    assert [item.id for item in forward] == ["a", "y"]
    assert [request.url.params.get("after") for request in requests] == [None, "n1"]


def test_a_fake_page_has_its_items_and_never_a_next_page() -> None:
    requests: List[httpx.Request] = []
    page = _sync_resource(requests)._get_api_list("/singles", model=Card, page=SyncSinglePage[Card])

    assert [item.id for item in page] == ["only"]
    assert page.next_page_info() is None
    assert not page.has_next_page()
    assert len(requests) == 1


def test_a_cursor_sent_in_the_body_is_merged_into_the_next_posts_json() -> None:
    requests: List[httpx.Request] = []
    page = _sync_resource(requests)._get_api_list(
        "/search", model=Card, page=SyncSearchPage[Card], method="post", body={"query": "q"}
    )

    assert [item.id for item in page] == ["a", "b"]
    assert [json.loads(request.content) for request in requests] == [{"query": "q"}, {"query": "q", "cursor": "s2"}]
    assert all(request.method == "POST" for request in requests)


def test_an_offset_list_walks_three_pages_and_stops_at_the_total() -> None:
    requests: List[httpx.Request] = []
    page = _sync_resource(requests)._get_api_list("/payouts", model=Card, page=SyncOffsetPage[Card])

    assert [item.id for item in page] == ["po_1", "po_2", "po_3", "po_4", "po_5"]
    assert [request.url.params.get("offset") for request in requests] == [None, "2", "4"]


def test_an_offset_list_stops_on_an_empty_page_before_its_total() -> None:
    requests: List[httpx.Request] = []
    page = _sync_resource(requests)._get_api_list("/short-payouts", model=Card, page=SyncOffsetPage[Card])

    assert [item.id for item in page] == ["po_1", "po_2"]
    assert [request.url.params.get("offset") for request in requests] == [None, "2"]


def test_a_cursor_url_list_walks_three_pages_and_stops_on_a_missing_url() -> None:
    requests: List[httpx.Request] = []
    page = _sync_resource(requests)._get_api_list("/urls", model=Card, page=SyncURLPage[Card])

    assert [item.id for item in page] == ["u1", "u2", "u3"]
    assert [request.url.params.get("cursor") for request in requests] == [None, "c2", "c3"]


def test_a_cursor_url_list_read_from_the_link_header_follows_rel_next() -> None:
    requests: List[httpx.Request] = []
    page = _sync_resource(requests)._get_api_list("/links", model=Card, page=SyncLinkPage[Card])

    assert [item.id for item in page] == ["l1", "l2"]
    assert [request.url.params.get("page") for request in requests] == [None, "2"]


def test_an_offset_list_with_no_total_walks_until_an_empty_page() -> None:
    requests: List[httpx.Request] = []
    page = _sync_resource(requests)._get_api_list("/open-payouts", model=Card, page=SyncOpenOffsetPage[Card])

    assert [item.id for item in page] == ["po_1", "po_2", "po_3"]
    assert [request.url.params.get("offset") for request in requests] == [None, "2", "3"]
