from typing import overload
from typing_extensions import Literal, NotRequired, Required, TypedDict


def rename_keyword(*, title: str) -> None: ...


def add_annotation(a: int) -> None: ...


@overload
def annotate_implementation(a: int, /) -> int: ...
@overload
def annotate_implementation(a: str) -> str: ...
def annotate_implementation(a: int | str) -> int | str: ...


def add_optional_keyword(a: int, *, retries: int = 0) -> None: ...


def add_required_keyword(a: int, *, retries: int) -> None: ...


def rename_positional_only(b: int, /) -> None: ...


def remove_parameter(a: int) -> None: ...


@overload
def remove_overload(a: int, /) -> int: ...
def remove_overload(a): ...


@overload
def add_overload(a: int, /) -> int: ...
@overload
def add_overload(a: str) -> str: ...
@overload
def add_overload(a: bytes) -> bytes: ...
def add_overload(a): ...


@overload
def reorder_overloads(a: str) -> str: ...
@overload
def reorder_overloads(a: int, /) -> int: ...
def reorder_overloads(a): ...


class Options(TypedDict, total=False):
    stream: Required[bool]


class Strict(TypedDict):
    flag: NotRequired[bool]


Grow = Literal["fast", "slow", "turbo"]
Shrink = Literal["fast"]
Widen = Literal["fast", "turbo"]
