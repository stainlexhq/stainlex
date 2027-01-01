"""Collects the public members of a class, inherited ones included, as symbols."""
import ast

from surface_ast import describe_type, flatten, last_name, literal_text, render_type
from surface_signatures import callable_symbol, decorator_names, make_symbol, signature_defs


ENUM_BASES = {"Enum", "IntEnum", "StrEnum", "Flag", "IntFlag"}


RESOURCE_BASES = {"SyncAPIResource", "AsyncAPIResource"}


PROPERTY_DECORATORS = {"property", "cached_property"}


class Member:
    """One public member of a class: kind is field, enum, prop or method."""

    def __init__(self, kind, name, module, nodes=None, annotation=None, optional=False, static=False):
        self.kind, self.name, self.module, self.nodes = kind, name, module, nodes
        self.annotation, self.optional, self.static = annotation, optional, static


def derives_from(package, decl, base_names, seen=()):
    """Whether the class has a base of one of these names, its own or one an in-package base has."""
    for base in decl.node.bases:
        resolved = package.resolve_expression(decl.module, base)
        if last_name(base) in base_names or (resolved and resolved.kind == "class" and resolved.identity() not in seen
                                             and derives_from(package, resolved, base_names, seen + (decl.identity(),))):
            return True
    return False


def is_enum(package, decl):
    return derives_from(package, decl, ENUM_BASES)


def has_default(value):
    """Whether a class-body field declares a default, as a Pydantic `Field(...)` or a plain value does."""
    if value is None:
        return False
    if isinstance(value, ast.Call) and last_name(value.func) == "Field":
        explicit = value.args and not (isinstance(value.args[0], ast.Constant) and value.args[0].value is Ellipsis)
        return bool(explicit) or any(k.arg in ("default", "default_factory") for k in value.keywords)
    return True


def field_member(decl, statement, is_typed, is_total):
    _, _, marker = describe_type(statement.annotation)
    if is_typed:
        optional = marker == "NotRequired" or (not is_total and marker != "Required")
    else:
        optional = has_default(statement.value)
    return Member("field", statement.target.id, decl.module, annotation=statement.annotation, optional=optional,
                  static=marker == "ClassVar")


def method_member(decl, name, defs):
    kinds = decorator_names(defs[0])
    signatures = signature_defs(defs)
    if kinds & PROPERTY_DECORATORS:
        return Member("prop", name, decl.module, annotation=defs[0].returns)
    return Member("method", name, decl.module, nodes=signatures, static=bool(kinds & {"staticmethod", "classmethod"}))


def is_public_target(target):
    return isinstance(target, ast.Name) and not target.id.startswith("_")


def own_members(package, decl):
    node = decl.node
    is_typed = any(last_name(b) == "TypedDict" for b in node.bases)
    is_total = not any(k.arg == "total" and isinstance(k.value, ast.Constant) and k.value.value is False
                       for k in node.keywords)
    enum, members, functions = is_enum(package, decl), {}, {}
    for statement in flatten(node.body):
        if isinstance(statement, (ast.FunctionDef, ast.AsyncFunctionDef)):
            if not decorator_names(statement) & {"setter", "deleter"}:
                functions.setdefault(statement.name, []).append(statement)
        elif isinstance(statement, ast.AnnAssign) and is_public_target(statement.target):
            members[statement.target.id] = field_member(decl, statement, is_typed, is_total)
        elif enum and isinstance(statement, ast.Assign) and is_public_target(statement.targets[0]):
            name = statement.targets[0].id
            members[name] = Member("enum", name, decl.module, annotation=statement.value)
    for name, defs in functions.items():
        if name == "__init__" or not name.startswith("_"):
            members[name] = method_member(decl, name, defs)
    return members


def collect_members(package, decl, seen=()):
    """The class's members with those of its in-package bases: the first base wins, the class itself last."""
    members = {}
    for base in reversed(decl.node.bases):
        resolved = package.resolve_expression(decl.module, base)
        if resolved and resolved.kind == "class" and resolved.identity() not in seen:
            members.update(collect_members(package, resolved, seen + (decl.identity(),)))
    members.update(own_members(package, decl))
    return members


def resource_symbols(package, prefix, member, stack):
    """
    The methods of a resource, under its path. A property that returns an in-package class is a resource; so is an
    annotated attribute, as an older SDK's client declares them, whose class has an API resource base: a model's
    fields hold classes too, and are none.
    """
    target = package.resolve_expression(member.module, member.annotation) if member.annotation else None
    if not target or target.kind != "class" or target.identity() in stack:
        return []
    if member.kind == "field" and not derives_from(package, target, RESOURCE_BASES):
        return []
    symbols = []
    for name, held in sorted(collect_members(package, target).items()):
        if held.kind == "method" and name != "__init__":
            symbols.append(callable_symbol(f"{prefix}.{name}", "method", held.nodes, not held.static))
        elif held.kind in ("prop", "field"):
            symbols += resource_symbols(package, f"{prefix}.{name}", held, stack + (target.identity(),))
    return symbols


def member_symbols(package, path, decl):
    """The class's members, each owned by the declaration and the path they are listed under, then its resource methods."""
    members, resources = [], []
    for name, member in sorted(collect_members(package, decl).items()):
        if member.kind == "method":
            member_path = f"{path}.constructor" if name == "__init__" else f"{path}{'.' if member.static else '#'}{name}"
            members.append(callable_symbol(member_path, "method", member.nodes, not member.static))
        elif member.kind == "enum":
            members.append(make_symbol(f"{path}.{name}", "constant", literal_text(member.annotation)))
        else:
            text, nullable, _ = describe_type(member.annotation) if member.annotation else ("", False, None)
            join = "." if member.static else "#"
            members.append(make_symbol(f"{path}{join}{name}", "property", render_type(text, nullable),
                                       member.optional, nullable))
            if member.kind in ("prop", "field"):
                resources += resource_symbols(package, f"{path}.{name}", member, (decl.identity(),))
    owner = {"declaration": decl.identity(), "path": path}
    return [{**symbol, "owner": owner} for symbol in members] + resources
