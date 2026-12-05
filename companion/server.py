"""Local Discord thread index. Run with python3 server.py."""
from dataclasses import dataclass, field
from functools import partial
from http.client import HTTPSConnection
from http.server import BaseHTTPRequestHandler, HTTPServer
import hmac
import os
import json
import re
from urllib.error import HTTPError


from permissions import Principal, array, mask, parse_overwrites, snowflake, unique_index


@dataclass(frozen=True)
class Config:
    guild: str
    viewer: str
    bot_token: str = field(repr=False)
    pairing: str = field(repr=False)

    @classmethod
    def from_env(cls, env):
        pairing = env.get("THREADS_PAIRING_TOKEN", "")
        bot = env.get("DISCORD_BOT_TOKEN", "")
        if not re.fullmatch(r"[0-9a-f]{64}", pairing) or pairing == bot:
            raise ValueError("use a separate random 32-byte hex pairing token")
        if not re.fullmatch(r"[!-~]+", bot):
            raise ValueError("missing or invalid bot credential")
        return cls(snowflake(env.get("DISCORD_GUILD_ID")), snowflake(env.get("DISCORD_VIEWER_ID")), bot, pairing)


# Parent types allowed by Discord: announcement, text, forum, media.
PARENT_TYPES = {10: {5}, 11: {0, 15, 16}, 12: {0}}


def joined(get, thread_id, who):
    try:
        membership = get(f"/channels/{thread_id}/thread-members/{who}")
    except HTTPError as exc:
        if exc.code in (403, 404):
            return False
        raise
    return membership.get("id") == thread_id and membership.get("user_id") == who


def list_threads(guild, viewer, get):
    base = f"/guilds/{guild}"
    active = get(base + "/threads/active")["threads"]
    parents = unique_index(get(base + "/channels"), lambda p: p)
    info = get(base)
    bot = get("/users/@me")
    if info["id"] != guild or bot.get("bot") is not True or bot["id"] == viewer:
        raise ValueError("unverified guild or bot")
    roles = unique_index(info["roles"], lambda r: mask(r["permissions"]))
    people = [Principal.load(id, get(f"{base}/members/{id}"), guild, snowflake(info["owner_id"]), roles)
              for id in (viewer, snowflake(bot["id"]))]
    rows = []
    for thread in array(active):
        if thread["thread_metadata"]["archived"] is not False:
            continue
        kind = thread["type"]
        thread_id = snowflake(thread["id"])
        parent = parents.get(snowflake(thread["parent_id"]))
        if (thread["guild_id"] != guild or type(kind) is not int or kind not in PARENT_TYPES
                or parent is None or parent["guild_id"] != guild or type(parent["type"]) is not int
                or parent["type"] not in PARENT_TYPES[kind]
                or not all(isinstance(obj["name"], str) and obj["name"] for obj in (thread, parent))):
            continue
        overwrites = parse_overwrites(parent)
        if not all(p.can_read(guild, overwrites) for p in people):
            continue
        if kind == 12 and not all(joined(get, thread_id, p.id) for p in people):
            continue
        rows.append(dict(id=thread["id"], name=thread["name"], parent_id=parent["id"], parent_name=parent["name"]))
    return rows


def discord_get(token, path):
    conn = HTTPSConnection("discord.com", timeout=10)
    try:
        conn.request("GET", "/api/v10" + path, headers={"Authorization": "Bot " + token,
                     "User-Agent": "DiscordBot (https://discord.com/developers/docs, 1.0)"})
        response = conn.getresponse()
        if response.status != 200:
            raise HTTPError(path, response.status, "Discord request failed", response.headers, None)
        return json.loads(response.read())
    finally:
        conn.close()


def make_server(config, reader=list_threads, *, port=8766):
    route = f"/v1/guilds/{config.guild}/threads"
    expected = ("Bearer " + config.pairing).encode("ascii")
    get = partial(discord_get, config.bot_token)

    class Handler(BaseHTTPRequestHandler):
        timeout = 10

        def log_message(self, format, *args):
            # A malformed client may put credentials in the URL. Do not log requests.
            pass

        def reply(self, status, payload):
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            auth = self.headers.get_all("Authorization", [])
            if len(auth) != 1 or not hmac.compare_digest(auth[0].encode("latin-1"), expected):
                return self.reply(401, {"error": "unauthorized"})
            if self.path != route:
                return self.reply(404, {"error": "not found"})
            try:
                rows = reader(config.guild, config.viewer, get)
            except Exception:
                # No partial list, upstream diagnostics, or stale permission fallback.
                return self.reply(502, {"error": "Discord lookup failed"})
            self.reply(200, {"threads": rows})

    return HTTPServer(("127.0.0.1", port), Handler)


if __name__ == "__main__":
    try:
        config = Config.from_env(os.environ)
    except ValueError as exc:
        raise SystemExit(str(exc)) from None
    with make_server(config) as httpd:
        httpd.serve_forever()
