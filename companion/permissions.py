"""Discord guild roles and parent-channel overwrites, evaluated for one member."""
from dataclasses import dataclass
import re

VIEW_CHANNEL = 1 << 10
READ_MESSAGE_HISTORY = 1 << 16
ADMINISTRATOR = 1 << 3
REQUIRED = VIEW_CHANNEL | READ_MESSAGE_HISTORY


def snowflake(value):
    if not isinstance(value, str) or not re.fullmatch(r"[1-9][0-9]{0,19}", value) or int(value) >= 2**64:
        raise ValueError("invalid Discord ID")
    return value


def array(value):
    if not isinstance(value, list):
        raise ValueError("expected array")
    return value


def mask(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{1,30}", value):
        raise ValueError("invalid permissions")
    return int(value)


def unique_index(items, parse):
    result = {}
    for item in array(items):
        key = snowflake(item["id"])
        if key in result:
            raise ValueError("duplicate ID")
        result[key] = parse(item)
    return result


@dataclass(frozen=True)
class Principal:
    id: str
    roles: frozenset
    base: int
    privileged: bool

    @classmethod
    def load(cls, who, member, guild, owner, roles):
        if member["user"]["id"] != who or member.get("pending", False) is not False:
            raise ValueError("unverified guild member")
        assigned = frozenset(snowflake(r) for r in array(member["roles"]))
        base = roles[guild]
        for r in assigned:
            base |= roles[r]
        return cls(who, assigned, base, who == owner or bool(base & ADMINISTRATOR))

    def can_read(self, guild, overwrites):
        if self.privileged:
            return True
        def apply(bits, ids, kind):
            deny = allow = 0
            for id in ids:
                d, a = overwrites.get((kind, id), (0, 0))
                deny |= d
                allow |= a
            return (bits & ~deny) | allow

        bits = apply(self.base, [guild], 0)
        bits = apply(bits, self.roles, 0)
        bits = apply(bits, [self.id], 1)
        return bits & REQUIRED == REQUIRED


def parse_overwrites(parent):
    result = {}
    for ow in array(parent["permission_overwrites"]):
        kind = ow["type"]
        key = (kind, snowflake(ow["id"]))
        if type(kind) is not int or kind not in (0, 1) or key in result:
            raise ValueError("invalid overwrite")
        deny, allow = mask(ow["deny"]), mask(ow["allow"])
        if deny & allow:
            raise ValueError("conflicting overwrite")
        result[key] = deny, allow
    return result
