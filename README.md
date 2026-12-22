# Discord Web List All Threads

## Install in Chrome

No build step is needed. Chrome 116 or newer loads the files in `extension/` directly. Node.js, npm, and Python are not required for installation.

1. If you already cloned the feature branch, use that checkout. Otherwise, while [PR #1](https://github.com/LuisMunozVillarreal/discord-web-list-all-threads/pull/1) is open, clone it into a folder you intend to keep:

   ```sh
   git clone --branch feat/discord-web-list-all-threads https://github.com/LuisMunozVillarreal/discord-web-list-all-threads.git
   ```

2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select `discord-web-list-all-threads/extension/`, the folder containing `manifest.json`, not the repository root. Leave it in place; Chrome loads it from that path.
4. Refresh any open Discord Web tabs.

To update later, run `git pull --ff-only` in the checkout, click **Reload** on the extension's card in `chrome://extensions`, then refresh Discord. You do not need to load the folder again.

## Using the extension

Missing open threads appear as indented links under their parent channel. Click a link or press Enter to open the thread inside Discord without reloading the tab. Modified clicks and new-tab actions use the browser normally. If Discord’s mounted router cannot be identified, the link falls back to ordinary browser navigation. There is no scan button, panel, bot or pairing step.

Right-click anywhere on an added row to open Discord's own menu for that thread. Discord decides which actions you can use. If the extension cannot identify the menu loader, the browser's default menu remains available.

Discord keeps its own thread rows, badges and controls. The extension adds links only for missing IDs. Two threads with the same title can both appear. When Discord renders a native row for an added thread, the native row takes precedence.

When a native thread row is mounted, the extension uses Discord's layout, typography, branch connectors and hover styling for its links. It does not copy another thread's unread state, badges, or actions. If the native layout is unavailable or unrecognized, the thread remains a plain navigable link.

## What the extension can see

The extension reads the current server's mounted channel list and thread metadata already in the client. It does not open menus, move focus, scroll, switch channels or make requests to discover threads. It does not read messages, tokens, browser storage or network traffic, and does not persist thread data. The [standalone companion](companion/README.md) is separate; the extension no longer connects to it.

**Coverage is partial.** If a parent isn't mounted, the client hasn't loaded a thread, or the extension can't verify the record, it adds nothing for that thread. No added links does not mean a channel has no open threads.

### Source and compatibility

The extension reads `ChannelStore.getAllThreadsForParent` from Flux hook refs on mounted sidebar components. It verifies each record against `getChannel(id)`, its guild and parent, thread type, name, explicit `threadMetadata.archived === false` and `PermissionStore.can(VIEW_CHANNEL, channel)`. These are private client implementation details, not a supported Discord API. Only on a context-menu request, the extension uses Discord's Webpack runtime to load the same thread menu as the sidebar. It passes the clicked thread's current channel record to Discord rather than reusing a different row's handler.

In the observed layout, the parent channel link is in one list item and its native threads are buttons in the next item's `ul[role="group"]`. The extension checks that the native thread records belong to the parent before appending its own list items. If there is no group, it adds links inside a parent row only when its link explicitly indicates that it is expanded. Ambiguous groups and unsupported layouts are skipped.

In one signed-in channel, the cache held 129 threads, 28 explicitly open. Discord displayed four of those as sidebar buttons. The already-open native Threads dialog independently identified the same 28 open IDs. After a normal extension and Discord tab reload, with that dialog closed, the cache held 35 records and still had 28 open. Version 0.4.1 displayed the four native buttons followed by 24 distinct links. All 24 destinations and titles matched the missing records for that parent. No thread was opened or changed during verification. This is evidence for that channel, not a cold-start or server-wide guarantee.

## Verify locally

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npx playwright-core install chromium  # if not already cached
npm run test:e2e
python3 -B -m unittest discover -s companion -v
```

Use Node.js 22. `CHROMIUM_PATH` can point to an extension-capable Chrome for Testing executable. The browser suite loads the unpacked extension in a temporary profile and checks its version in Chrome. It models the observed sibling group and native button IDs with synthetic records and intercepted requests, including a recycled group belonging to a different parent. The suite exercises actual link navigation without opening a real thread.
