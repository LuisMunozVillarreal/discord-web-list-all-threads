# Local Discord thread companion

This service lists active (unarchived) threads for one Discord server and one viewer. It uses only Python's standard library. It makes HTTPS GET requests with an existing bot token; it never fetches messages, joins threads, or changes Discord state.

The inline sidebar extension does not call this service. These instructions are for standalone API clients only.

## Configure and run

1. On the same machine as the client, use a trusted local account with Python 3.10 or newer. The existing bot and the intended viewer must already belong to the server. Both need **View Channel** and **Read Message History** on each parent to be listed. For a private thread, both must already be members of that thread. Do not grant Administrator, Manage Threads, or write permissions for this service.
2. Enable Developer Mode in Discord and copy the server ID and the **intended viewer's user ID**, not a channel ID, display name, or bot ID. Set `DISCORD_GUILD_ID` and `DISCORD_VIEWER_ID` to those decimal strings in the server process's environment. Supply the existing raw bot credential as `DISCORD_BOT_TOKEN` from your local secret store, without a `Bot ` prefix. Never use a Discord user token.
3. In a private terminal, generate a separate bearer with `python3 -c 'import secrets; print(secrets.token_hex(32))'`. Store the 64 lowercase hex characters in your secret store. Inject them into the companion as `THREADS_PAIRING_TOKEN` and configure the standalone API client with **only this pairing token**. Do not put tokens in source, shell history, URLs, or chat. A bearer holder acts as the configured viewer regardless of the Discord account currently open in the browser. Generate a new bearer and restart when changing the viewer or guild, or to revoke a pairing.
4. From `companion/`, run `python3 server.py` in the foreground. Stop with Ctrl+C. It binds only `127.0.0.1:8766`; do not proxy or forward this port. If the port is occupied, identify the existing listener rather than pairing with it.

## Request and response

```http
GET /v1/guilds/100/threads HTTP/1.1
Host: 127.0.0.1:8766
Authorization: Bearer <pairing token>
```

Replace `100` with the configured guild ID. No query parameters, cookies, or viewer headers are needed. Example response with synthetic IDs:

```json
{"threads":[{"id":"301","name":"Planning","parent_id":"201","parent_name":"general"}]}
```

`200` with an empty array means no threads met the checks. `401` means the bearer was missing or invalid. `404` means the authenticated path did not match the configured guild route. `502` means Discord data or permissions could not be verified for the request, including on a rate limit; retry later. There is no stale-list fallback.

## Visibility rules

Each request reads Discord's [active guild threads](https://docs.discord.com/developers/resources/guild#list-active-guild-threads), guild roles, parent channels, bot identity, and both guild memberships. There is no creation-date or last-activity cutoff. The companion computes [effective parent permissions](https://docs.discord.com/developers/topics/permissions) for each identity, applying everyone, aggregate role, then member overwrites. Guild owners and administrators bypass channel overwrites, but not the companion's private-membership requirement. For private threads the service checks [each specific thread member](https://docs.discord.com/developers/resources/channel#get-thread-member); denied or absent membership omits that thread. It does not infer viewer membership from the bot's active list. These Discord reads are separate requests, not an atomic snapshot.

## Local verification

From this directory run `python3 -B -m unittest -v`. Tests use synthetic credentials, Discord fixtures, and short-lived loopback listeners on OS-assigned ports. No setup, installation, or live Discord access is required.
