from typing import overload
from typing_extensions import Literal, NotRequired, Required, TypedDict


def rename_keyword(*, name: str) -> None: ...


def add_annotation(a) -> None: ...


@overload
def annotate_implementation(a: int, /) -> int: ...
@overload
def annotate_implementation(a: str) -> str: ...
def annotate_implementation(a): ...


def add_optional_keyword(a: int) -> None: ...


def add_required_keyword(a: int) -> None: ...


def rename_positional_only(a: int, /) -> None: ...


def remove_parameter(a: int, b: int) -> None: ...


@overload
def remove_overload(a: int, /) -> int: ...
@overload
def remove_overload(a: str) -> str: ...
def remove_overload(a): ...


@overload
def add_overload(a: int, /) -> int: ...
@overload
def add_overload(a: str) -> str: ...
def add_overload(a): ...


@overload
def reorder_overloads(a: int, /) -> int: ...
@overload
def reorder_overloads(a: str) -> str: ...
def reorder_overloads(a): ...


class Options(TypedDict, total=False):
    stream: NotRequired[bool]


class Strict(TypedDict):
    flag: Required[bool]


Grow = Literal["fast", "slow"]
Shrink = Literal["fast", "slow"]
Widen = Literal["fast"]
