# Tying a request or cookie change to the page that caused it

Research for [issue 6](https://github.com/pr1v33/vp-cookie-watch-web/issues/6), 2026-12-23. No experiment was run in a browser.

## Short answer

- For a **subresource** request, `documentId` is the document that made it. This is the signal to trust. It is documented ("The UUID of the document making the request"), Chrome 106+, and optional.
- For a **navigation** request (`main_frame` or `sub_frame`), there is no `documentId` in current source: the new document does not exist yet. Nothing documents a way to know, at that point, that the navigation will commit.
- **Late requests** (beacons, keepalive fetches) can arrive after the old document is gone. Source indicates they then carry `tabId: -1` and no `documentId`. They cannot be tied to a tab.
- **`cookies.onChanged` identifies no writer**: no tab, frame, document or request.
- The suspicion in the ticket is consistent with the documentation: there is **no defined ordering** between `webRequest` and `webNavigation`, and `onBeforeRequest` for `main_frame` fires before anything has committed.

## Recommended signals

1. Attribute by `documentId`, not by `tabId` plus "whatever site the tab is on now".
2. Keep a registry `documentId -> {tabId, top-level Site}` filled from `webNavigation.onCommitted` (outermost frame: Site of `url`; child frame: inherit from `parentDocumentId`). Persist it in `chrome.storage.session`.
3. A request can reach the extension before its document's `onCommitted`. Hold observations for an unknown `documentId`, or resolve it with `webNavigation.getFrame({documentId})`.
4. Switch a tab's Site on commit, not on `onBeforeRequest`. Hold what the `main_frame` request itself shows (by `requestId`) until the commit; drop or set it aside if the navigation does not commit.
5. A request with no `documentId` and `tabId: -1` has no documented page. Do not guess; record it as unattributed if it is kept. `initiator` is only an origin, not a page or a Site visited.
6. For content-script messages use `sender.documentId`.
7. Treat `cookies.onChanged` as "this cookie exists in this cookie store", never as "this page wrote it". For attributable writes use `Set-Cookie` on a request that has a `documentId`.

`webNavigation` needs a new manifest permission, but it should add no new install warning for this extension (see below).

## How to read the labels

- **Documented**: stated in Chrome documentation or a web specification.
- **Source**: inferred from Chromium `main` at [`2b4f24e`](https://github.com/chromium/chromium/tree/2b4f24e90022cdfab703a784b7860fcc9131d590) or its tests. Not an API promise, and older Chrome versions may differ.
- **Not established**: needs an experiment or has no primary source.

## webRequest fields

Reference: [webRequest API](https://developer.chrome.com/docs/extensions/reference/api/webRequest).

| Field | Documented meaning | Absent or special | Chrome |
|---|---|---|---|
| `documentId` | "The UUID of the document making the request" | optional | 106 |
| `parentDocumentId` | UUID of the parent document owning this frame | not set if there is no parent | 106 |
| `documentLifecycle` | lifecycle the document is in: `prerender`, `active`, `cached`, `pending_deletion` ([extensionTypes](https://developer.chrome.com/docs/extensions/reference/api/extensionTypes)) | optional on `onBeforeRequest` | 106 |
| `frameType` | type of frame the request occurred in | optional on `onBeforeRequest` | 106 |
| `frameId` | 0 for the main frame, positive for a subframe; for `main_frame`/`sub_frame` requests it is the frame being loaded | | - |
| `parentFrameId` | frame wrapping the one that sent the request | -1 if none | - |
| `initiator` | origin where the request was initiated; unchanged by redirects | optional; `"null"` for opaque origins | 63 |
| `tabId` | tab in which the request takes place | -1 if not related to a tab | - |

Source:

- `documentId` and `parentDocumentId` are emitted only when set; `frameType` and `documentLifecycle` only when `frameId >= 0` ([event details](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/extensions/browser/api/web_request/web_request_event_details.cc#L148)).
- `initiator` is also withheld if the extension has no permission for the initiator ([same file](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/extensions/browser/api/web_request/web_request_event_details.cc#L354)).
- For subresources the browser looks up the frame that owns the loader when it processes the request ([request info](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/extensions/browser/api/web_request/web_request_info.cc#L336), [frame map](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/extensions/browser/extension_api_frame_id_map.cc#L242)). Chromium now creates a new frame host for each cross-document navigation by default ([RenderDocument on](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/content/common/features.cc#L994), [level `all-frames`](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/content/common/content_navigation_policy.cc#L98)), so the lookup yields the requesting document, not its successor. Versions where frame hosts were reused were not checked.

### `main_frame` before commit

- **Source**: navigation requests are built with an empty document ID on purpose: "the current document isn't relevant to the new navigation" ([navigation UI data](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/extensions/browser/extension_navigation_ui_data.cc#L87)). A top-level one has no `parentDocumentId` either. A `sub_frame` request has `parentDocumentId` but no `documentId`, which a [Chromium test](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/chrome/test/data/extensions/api_test/webrequest/test_unload6.js#L87) asserts.
- The documentation's wording ("document making the request") does not spell this out. Do not use `documentId` on a navigation request.

## webNavigation

Reference: [webNavigation API](https://developer.chrome.com/docs/extensions/reference/api/webNavigation).

Documented:

- Order for a successful navigation: `onBeforeNavigate`, `onCommitted`, `onDOMContentLoaded`, `onCompleted`. An error gives `onErrorOccurred` and nothing further for that navigation. A parent's `onCommitted` precedes its children's `onBeforeNavigate`.
- `onCommitted` carries `documentId`, `url`, `tabId`, `frameId`, `frameType`, `documentLifecycle`, `parentDocumentId` (the document fields are Chrome 106+). It fires when the browser has decided to switch to the new document.
- "There is no defined ordering between events of the webRequest API and the events of the webNavigation API." `webRequest` events may still arrive for frames that already started a new navigation.
- `getFrame({documentId})` (Chrome 106+) returns the frame's `url`; it returns nothing if it cannot find it.
- History API and fragment changes fire `onHistoryStateUpdated` and `onReferenceFragmentUpdated`, so a document's URL can change.
- A `documentId` is unique per document and changes when a frame navigates to a new document ([instant navigation post](https://developer.chrome.com/blog/extension-instantnav)). Use `frameType`, not `frameId == 0`, to find outermost frames.

Source:

- `webRequest` and `webNavigation` take document IDs from [the same function](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/extensions/browser/extension_api_frame_id_map.cc#L253), so they match.
- `onBeforeNavigate` has no `documentId` ([helpers](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/chrome/browser/extensions/api/web_navigation/web_navigation_api_helpers.cc#L61)).
- A commit of an error page is reported as `onErrorOccurred`, not `onCommitted` ([tab observer](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/chrome/browser/extensions/api/web_navigation/web_navigation_tab_observer.cc#L92)). The registry must cope with requests from error pages.
- `getFrame` finds only documents that still exist ([implementation](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/chrome/browser/extensions/api/web_navigation/web_navigation_api.cc)), so it cannot resolve a destroyed one. Record at commit.

Permission:

- Documented: requires `"webNavigation"`; its warning is "Read your browsing history" ([permissions list](https://developer.chrome.com/docs/extensions/reference/permissions-list)). `tabs`, which this extension already has, shows the same warning.
- Source: the all-hosts warning (from `<all_urls>`) [absorbs both](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/chrome/common/extensions/permissions/chrome_permission_message_rules.cc#L389). So adding it should not change the warnings or disable the extension on update. Check by updating a packed build.

## Cases

### Late requests: `sendBeacon`, keepalive fetch

- Documented: beacons are keepalive fetches that the user agent transmits without blocking unload ([Beacon](https://www.w3.org/TR/beacon/)); keepalive lets a request outlive its environment ([Fetch](https://fetch.spec.whatwg.org/#request-keepalive-flag)). Neither says anything about extension attribution.
- Source: Chromium sends keepalive requests [from the browser process](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/third_party/blink/common/features.cc#L992), and they can start after the document is destroyed ([loader service](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/content/browser/loader/keep_alive_url_loader_service.cc#L301)). Frame data for a deleted frame is kept only [until the next task](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/extensions/browser/extension_api_frame_id_map.cc#L376). After that the defaults apply: `tabId -1`, `frameId -1`, no `documentId`.
- So a late request either carries the old `documentId` (document still alive, possibly `pending_deletion` or `cached`) or nothing. By the source above it should not carry the new document's ID.
- A [2015 bug report](https://issues.chromium.org/issues/41195713) describes beacons arriving with `tabId: -1`. Its current status was not established.
- **Experiment**: which of the two outcomes is typical for an unload beacon, same-site and cross-site, and whether the request reaches `webRequest` at all.

### Redirects

- Documented: one `requestId` for the whole chain; `initiator` does not change.
- Source: request info is [rebuilt on each hop](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/extensions/browser/api/web_request/web_request_proxying_url_loader_factory.cc#L288). A subresource whose document dies mid-chain may lose `documentId` and `tabId` on later hops. Cache them by `requestId` from the first event. A navigation redirect keeps the navigation's frame data and fires `onBeforeRequest` again with the new URL, so the first URL may belong to a different Site from the committed one.

### Navigations that never commit

- Documented: a 204 or 205 response, or a download (`Content-Disposition: attachment`), leaves the current document in place ([HTML](https://html.spec.whatwg.org/multipage/browsing-the-web.html)).
- Source: Chrome marks these [`ERR_ABORTED`](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/content/browser/renderer_host/navigation_request.cc#L5480), so expect `webNavigation.onErrorOccurred` and no `onCommitted`. The `main_frame` request has already fired in `webRequest`, and may even complete.
- **Experiment**: the exact event sequence for 204, download, user stop, and a navigation replaced by another.

### Prerendering

- Documented: documents report `documentLifecycle: "prerender"`; activation fires `onBeforeNavigate`, `onCommitted`, `onCompleted` with `"active"` and the same `documentId`. Prerendered outermost frames have a non-zero `frameId` ([post](https://developer.chrome.com/blog/extension-instantnav)).
- Source (test): a prerender issues a [`main_frame` request with `documentLifecycle: 'prerender'`](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/chrome/test/data/extensions/api_test/webrequest/test_prerendering.js#L122) before any user navigation.
- Consequence: its observations belong to a page not yet visited. Hold them until activation; discard if never activated. Activation is not expected to repeat the network request.
- **Experiment**: the `tabId` seen on prerender requests, and what signals a discarded prerender.

### Back/forward cache

- Documented: a restore fires `onBeforeNavigate`, `onCommitted`, `onCompleted` with the original `documentId`; no `onDOMContentLoaded`. The registry entry must therefore survive navigating away.
- Source / not established: a restore needs no network load, so there should be **no `main_frame` request**. Code that switches Site in `onBeforeRequest` would keep the previous Site. Confirm by experiment.

### Service worker requests

- Documented: `tabId` is -1 when a request is not related to a tab.
- Source: with no owning frame, the [frame lookup is skipped](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/extensions/browser/api/web_request/web_request_info.cc#L319), so service and shared worker requests have `tabId -1`, `frameId -1`, no `documentId`. `initiator` is the only hint, and a worker can serve several tabs.
- **Not established**: whether a page request answered by a controlling service worker is visible to `webRequest` as a page request, or only as the worker's own fetch. **Experiment** needed; it affects how much is missed.

### Other gaps

- Documented: requests served from the in-memory cache are invisible to `webRequest`.

## cookies.onChanged

Reference: [cookies API](https://developer.chrome.com/docs/extensions/reference/api/cookies).

- Documented: the event gives `removed`, `cause` (`evicted`, `expired`, `explicit`, `expired_overwrite`, `overwrite`) and the `cookie` (name, value, domain, path, `hostOnly`, `httpOnly`, `sameSite`, `storeId`, `partitionKey`, ...). An update fires twice: removal with `overwrite`, then a write with `explicit`.
- It does **not** give a tab, frame, document, request, URL, initiator or writing method (`Set-Cookie` or script). `storeId` identifies a cookie store shared by many tabs, not a tab.
- `partitionKey.topLevelSite` (Chrome 119+) names the top-level site for partitioned cookies only. It still names no tab or writer.
- `cookie.domain` is where the cookie is scoped, not the page the user was on.
- Source: the event is built [from the cookie change alone](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/extensions/browser/api/cookies/cookies_api.cc#L169).
- Not established: any ordering relative to `webRequest` or `webNavigation` events, or whether `Set-Cookie` headers seen in `onHeadersReceived` were actually accepted.

## Content script messages

Reference: [runtime.MessageSender](https://developer.chrome.com/docs/extensions/reference/api/runtime#type-MessageSender).

- Documented: `documentId` is "a UUID of the document that opened the connection"; `documentLifecycle` is the state **when the port was created** and may have changed since. Both optional, Chrome 106+. `url` is the sending frame's URL, not the top page's.
- Source: both are [set by the browser](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/extensions/browser/api/messaging/message_service.cc#L727) from the sending frame, only when a document ID [is available](https://github.com/chromium/chromium/blob/2b4f24e90022cdfab703a784b7860fcc9131d590/extensions/browser/api/messaging/extension_message_port.cc#L520). The page cannot choose them. It can still forge message *content* sent through a `postMessage` bridge.
- `sender.tab` describes the tab, which may have moved on. Do not take the Site from it.
- Not established: whether a message sent during unload still has `documentId`.

## What this means for the current service worker

From reading `src/background/service-worker.ts` against the above; none of it reproduced in a browser.

- `onBeforeRequest` resets the tab on every `main_frame` request. Old-page requests arriving before commit would be recorded against the new Site.
- The same reset happens for navigations that never commit and for prerenders (the tab would take the Site of a page never shown).
- A back/forward cache restore would likely not reset it at all.
- Requests with `tabId < 0` are dropped, which would include late beacons and service worker requests.
- Content script messages are recorded against the tab's current Site, ignoring `sender.documentId`.

## Experiments needed

Run in current stable Chrome, logging every `webRequest`, `webNavigation`, `cookies.onChanged` and `runtime.onMessage` event with `documentId`, `tabId` and `documentLifecycle`:

1. Unload `sendBeacon` and keepalive fetch, same-site and cross-site navigation, with and without a redirect.
2. 204, download, stopped and superseded navigations.
3. Speculation Rules prerender, activated and discarded.
4. Back/forward cache restore.
5. A site with a service worker that handles page fetches.
6. How often a subresource event arrives before its document's `onCommitted`.
7. Adding the `webNavigation` permission to an installed packed build.
