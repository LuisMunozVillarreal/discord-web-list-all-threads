# Changelog

## 0.4.9

Open the native thread menu even when Discord Web Voice Messages wraps its module before it loads.

## 0.4.8

Keep the clicked thread and its neighbours mounted while Discord loads the right-click menu, including before the first menu item appears.

## 0.4.7

Select the Discord runtime that owns the context menu when multiple bundles respond. This prevents Chrome's link menu from appearing instead of thread actions.

## 0.4.6

Handle right-clicks across the whole added row, including the indentation. Use the sidebar's thread menu loader when available and stop the channel-list menu from taking over.

## 0.4.5

Right-click an added thread to open Discord's native thread menu for that thread without navigating.

## 0.4.4

Keep added thread links in place when a context menu hides the sidebar from assistive technology. Archived threads and threads that lose view permission still disappear while the menu is open.

## 0.4.3

Ordinary clicks and Enter on added links open the thread through Discord's mounted router without reloading the tab. Modified clicks and new-tab actions retain normal browser behavior.

## 0.4.2

Added thread links use the mounted Discord thread row's indentation, branch connectors, typography and interaction styles. No unread indicator, badge, menu action or selection state is copied from the reference row.

## 0.4.1

Show permission-checked, loaded open threads as links under their parent channel. Discord's own rows take precedence. Removed the floating panel, menu scanner and extension pairing flow. No bot, network requests or stored credentials are used by the extension. This is a partial client-cache view, not a server inventory.

## 0.3.4

Read beyond the former row, time and viewport limits. Report open, closed and unverified observations, distinct open titles, elapsed time and why traversal stopped.

## 0.3.3

Continue a bounded channel scan when the virtualized list adjusts its height and scroll offset together and the same overlapping row confirms the movement. Unexplained movement still stops the read.

## 0.3.2

Renamed the extension to Discord Web List All Threads for its standalone release. Thread detection and companion permissions are unchanged.

## 0.3.1

Fix a false `Unknown` when Discord temporarily hides the thread list from accessibility tools while a row menu is open. After dismissal, the reader verifies the original title node and text before counting the row.

## 0.3.0

Read button cards in the native Threads popover. The reader inspects each card’s context menu for open or closed status without choosing an action. It shows confirmed titles without inventing links, preserves repeated titles, and reports partial coverage when scanning a virtualized list.

## 0.2.0

Added a bot-free current-channel reader. It opens Discord’s Threads control on request and reports a partial list only when open status and a destination are both explicit. The server-wide companion list remains a separate action.

## 0.1.0

First unpacked Chrome release. Browse the current server’s open threads by parent channel using a session-only pairing bearer for the local companion.
