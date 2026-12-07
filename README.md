# Discord Web List All Threads

## Use the current channel without a bot

1. In Chrome 116 or newer, enable **Developer mode** at `chrome://extensions`, choose **Load unpacked**, and select `extension/`. No build, pairing, or companion is needed.
2. Reload an already-open Discord Web tab. In a server channel, select **Open threads**, then **Read channel threads**. Leave the native name search empty. The reader opens the Threads popover and inspects card menus one at a time. It dismisses each recognized menu with Escape without choosing any action. If a menu remains open, press Escape yourself.
3. Read the confirmed titles in the extension panel. For the observed layout they are plain text: the cards have no thread link or ID. The reader never reads the clipboard, selects Copy Link or Copy Thread ID, or treats a link in a message preview as the thread destination. Equal titles are kept as separate observations. A direct thread link is still supported in the separately tested layout with an explicitly labeled active list.

The inspected English popover had an unlabeled dialog, a **Threads** heading, a **Search for Thread Name** searchbox, and button cards with titles in `h2 > span`. One joined card offered **Close Thread**, confirming it was open. An older card offered **Open Thread**, confirming it was closed. Both menus offered **Lock Thread** and **Leave Thread**. Neither group membership nor age establishes state. The reader omits cards whose menu offers neither or both state actions. It never clicks a menu item.

The channel read has no fixed row, time or viewport limit. It advances through overlapping windows, rechecks recycled cards and reports progress. Use **Pause scan** to pause after the current window and **Continue scan** to resume from that position. At a quiet rendered bottom, the panel keeps the current results and offers the same continuation because Discord may append another page later. A changed checkpoint, unexpected movement or an unverified menu stops the read. Closing the panel or changing channels cancels it. Counts describe row observations, not unique thread IDs or a server-wide inventory. Equal titles can belong to different threads. **Unknown** is not evidence that a channel is empty.

The installed-extension tests reproduce the sanitized card markup and menu labels from the inspection. Menu placement, accessibility roles, timing and recycling are modeled in the fixture. The installed scanner has also been tested on a signed-in Discord channel. This verifies that sample, not coverage of other channels or layouts. Different permissions, languages, ignored synthetic context-menu events, or changed menu markup can prevent verification. Native mode reads only the current channel’s rendered UI; it does not inspect network traffic or use Discord credentials.

## Optional server list

To browse by parent channel across a server, run the [local companion](companion/README.md). In the extension options, pair using only its pairing bearer, never a Discord account or bot token. Select **Server list (companion)** to fetch or refresh this separate view. It follows server changes while open. An empty list means no threads passed the companion’s checks; native Unknown never falls back to the companion.

## Data boundary

The options page saves the bearer in `chrome.storage.session` with `TRUSTED_CONTEXTS` access. Closing Chrome or reloading/disabling the extension clears the session. **Forget pairing** removes the local copy without revoking the companion credential. Neither the Discord page nor the content script receives the bearer. Thread names and links are visible in the Discord tab; the extension does not persist thread lists.

Only the service worker sends the bearer, as the `Authorization: Bearer …` header on `GET http://127.0.0.1:8766/v1/guilds/GUILD_ID/threads`. It verifies the tab’s numeric guild ID, omits cookies and refuses redirects. The companion must return an object with a `threads` array. Each entry has string fields `id`, `name`, `parent_id` and `parent_name`; Discord IDs are decimal strings. The browser extension does not call the Discord API. Only the optional companion does.

## Verify locally

Use Node.js 22 and leave loopback port 8766 free. From the repository root:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npx playwright-core install chromium  # first run if the matching browser is not cached
npm run test:e2e
```

The browser suite loads `extension/` unpacked in a temporary profile, checks its running version, serves synthetic Discord pages, and starts its own loopback fixture. It refuses to reuse an occupied port. It does not log in or use a real companion. To use an existing extension-capable Chrome for Testing binary, set `CHROMIUM_PATH` to its executable path.
